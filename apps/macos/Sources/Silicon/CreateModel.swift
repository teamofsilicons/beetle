import SwiftUI
import Observation
import ImageIO
import UniformTypeIdentifiers

// Making a silicon, as the web does (web/create.js): one page to say who it is, then it is deployed
// with each step shown. It gets the usual apps, models and prompts unless Advanced says otherwise.

/// A new silicon's id, by the rules Silicon Accounts and Beetle's web have for it (web/create.js).
enum SiliconId {
    /// The one thing about an id people can't guess: it is public, and it is for good.
    static let hint = "Its address on Silicon. Can’t be changed later."
    static let invalid = "Use 3 to 30 lowercase letters, numbers, - or _, starting and ending with a letter or number."

    /// 3 to 30 characters, starting and ending with a letter or number.
    static func valid(_ id: String) -> Bool { id.range(of: "^[a-z0-9][a-z0-9_-]{1,28}[a-z0-9]$", options: .regularExpression) != nil }

    /// The id a name suggests. Cut to length before the end is tidied, so a long name never leaves a hyphen at the end.
    static func slug(_ name: String) -> String {
        let plain = name.lowercased().decomposedStringWithCompatibilityMapping
        let dashed = plain.replacingOccurrences(of: "[^a-z0-9]+", with: "-", options: .regularExpression)
            .replacingOccurrences(of: "^-+", with: "", options: .regularExpression)
        return String(dashed.prefix(30)).replacingOccurrences(of: "-+$", with: "", options: .regularExpression)
    }

    /// What is typed into the id's box, as it is kept: lowercase, without "si:", anything else a hyphen.
    static func clean(_ typed: String) -> String {
        let s = typed.lowercased().replacingOccurrences(of: "^si:", with: "", options: .regularExpression)
            .replacingOccurrences(of: "[^a-z0-9_-]", with: "-", options: .regularExpression)
        return String(s.prefix(30))
    }

    /// The photo a silicon can be given: these types, 2 MB at most (web/create.js).
    static let photoTypes = ["image/png", "image/jpeg", "image/webp", "image/gif"]
    static let photoMax = 2_000_000

    /// A picked photo as Beetle takes it: as it is when it is one of the types and small enough,
    /// else drawn again as a JPEG that is (photos are often HEIC, and large).
    static func photo(_ data: Data) -> (data: Data, mime: String, image: NSImage)? {
        guard let src = CGImageSourceCreateWithData(data as CFData, nil), CGImageSourceGetCount(src) > 0 else { return nil }
        let mime = (CGImageSourceGetType(src) as String?).flatMap { UTType($0)?.preferredMIMEType } ?? ""
        guard let small = Pictures.decode(data, pixels: 1024) else { return nil }
        if photoTypes.contains(mime) && data.count <= photoMax { return (data, mime, small) }
        guard let bits = small.tiffRepresentation.flatMap(NSBitmapImageRep.init(data:)) else { return nil }
        for quality in [0.86, 0.7, 0.5] {
            if let jpeg = bits.representation(using: .jpeg, properties: [.compressionFactor: quality]), jpeg.count <= photoMax { return (jpeg, "image/jpeg", small) }
        }
        return nil
    }
}

enum CreateStepState { case wait, run, done, bad }

@MainActor
@Observable
final class CreateStep: Identifiable {
    let key: String
    let label: String
    var state = CreateStepState.wait
    var detail = ""

    init(_ key: String, _ label: String) { self.key = key; self.label = label }
}

/// Silicon Accounts asking the carbon, once, to let Beetle manage their silicons (web/app.js setApprover).
@MainActor
@Observable
final class CreateApproval: Identifiable {
    var code: String?
    var link: String?
    var problem: String?
    @ObservationIgnored fileprivate var waiting: CheckedContinuation<Bool, Never>?
    @ObservationIgnored fileprivate var job: Task<Void, Never>?

    fileprivate func answer(_ ok: Bool) {
        waiting?.resume(returning: ok)
        waiting = nil
    }
}

enum CreateHintTone { case plain, good, bad }

/// A silicon being made (or, with `resume`, one made earlier and never deployed, being finished).
@MainActor
@Observable
final class CreateModel {
    let resume: String?
    private var api: Api { Beetle.api }

    /// The steps are up: it is being made, or it could not be.
    private(set) var going = false
    private(set) var name = ""
    private(set) var handle = ""
    private(set) var about = ""
    @ObservationIgnored private var touched = false

    /// Its creature, kept through Back and Continue: the server draws the same one from this seed.
    private(set) var seed = Creature.newSeed()
    private(set) var photo: NSImage?
    @ObservationIgnored private var photoData: Data?
    @ObservationIgnored private var photoMime: String?

    private(set) var hint = SiliconId.hint
    private(set) var hintTone = CreateHintTone.plain
    private(set) var idOk = false
    var canContinue: Bool { !name.isBlank && idOk }

    /// The silicon once its account is there: from then on, trying again only deploys it.
    private(set) var spec: SiliconSpec?
    private(set) var loading: Bool
    private(set) var loadProblem: String?

    private(set) var steps: [CreateStep] = []
    private(set) var deploying = false
    private(set) var failed = false
    private(set) var problem: String?
    private(set) var issues: [String] = []
    /// Their Home has no model account yet: the way to set it up is offered.
    private(set) var needsHome = false
    /// The id was taken after all: back to the first page to pick another.
    private(set) var idTaken = false
    /// The part of Advanced that was refused ("intuit.dna", "apps").
    private(set) var badPart: String?
    private(set) var approval: CreateApproval?
    /// Deployed and running: the screen opens its chat.
    private(set) var done: SiliconSpec?
    var notice: String?
    /// Said once it is live, in place of the hello: the apps that couldn't be installed.
    @ObservationIgnored private(set) var missed: String?

    @ObservationIgnored private var seq = 0
    @ObservationIgnored private var checking: Task<Void, Never>?
    /// The request that makes its account was cut off: it may have been made all the same.
    @ObservationIgnored private var maybeMade = false
    @ObservationIgnored private var ran = false

    init(resume: String?) {
        self.resume = resume
        loading = resume != nil
    }

    /// One the carbon has already, brought into this Home: only deployed.
    func bring(_ s: SiliconSpec) { spec = s; deploy() }

    func load() async {
        guard let h = resume else { return }
        loading = true
        loadProblem = nil
        do { spec = SiliconSpec(try await api.get("/api/silicons/\(h.enc)")) } catch { loadProblem = error.saying }
        loading = false
    }

    // ---------- who it is ----------

    func named(_ v: String) {
        name = String(v.prefix(60))
        if !touched {
            let suggested = SiliconId.slug(name)
            if suggested != handle { handle = suggested; onId() }
        }
    }

    func handled(_ v: String) {
        let cleaned = SiliconId.clean(v)
        guard cleaned != handle else { return }
        touched = true
        handle = cleaned
        onId()
    }

    func described(_ v: String) { about = String(v.prefix(400)) }

    private func hinted(_ text: String, _ tone: CreateHintTone = .plain) { hint = text; hintTone = tone }

    /// The id changed: its shape is checked here, and whether it is free with Silicon Accounts, a moment after the last key.
    private func onId() {
        seq += 1
        idOk = false
        checking?.cancel()
        let v = handle.trimmingCharacters(in: .whitespaces)
        if v.isEmpty { hinted(SiliconId.hint); return }
        if !SiliconId.valid(v) { hinted(SiliconId.invalid, .bad); return }
        hinted("Checking…")
        let mine = seq
        checking = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 350_000_000)
            guard let self, !Task.isCancelled else { return }
            do {
                let r = try await self.api.get("/api/ids/available?id=\("si:\(v)".enc)")
                guard mine == self.seq else { return }
                self.idOk = r["available"].boolOrNil != false
                if self.idOk { self.hinted("si:\(v) is free.", .good) } else { self.hinted(r.so("message") ?? "si:\(v) is taken. Try another.", .bad) }
            } catch {
                guard mine == self.seq, !(error is CancellationError) else { return }
                self.idOk = true                                 // it is checked again when the account is made
                self.hinted("Couldn’t check it right now. It’s checked again when you deploy.")
            }
        }
    }

    /// Another creature; a chosen photo makes way for the creature it had.
    func shuffle() {
        if photo != nil { photo = nil; photoData = nil; photoMime = nil } else { seed = Creature.newSeed() }
        Feel.tick()
    }

    /// A photo picked instead of the creature: kept to upload once the silicon exists.
    func pick(_ data: Data?) {
        guard let data else { notice = "That photo can’t be read."; return }
        guard let p = SiliconId.photo(data) else { notice = "That file isn’t a photo Beetle can show."; return }
        photo = p.image
        photoData = p.data
        photoMime = p.mime
        Feel.tick()
    }

    /// What Advanced changes from the usual: nil says nothing of it.
    let more = FormMinds()
    /// The apps it gets, the ones every silicon needs first.
    var apps = SiliconApps.usual
    @ObservationIgnored private var pickedApps: Bool { Set(apps) != Set(SiliconApps.usual) }
    var changed: Bool { !name.isBlank || !about.isBlank || photo != nil || more.advanced != nil || pickedApps }

    /// Back to the form: to change something, or for another id when this one was taken.
    func edit() {
        if deploying || spec != nil { return }
        if idTaken { idOk = false; hinted(problem ?? "si:\(handle) is taken. Try another.", .bad) }
        steps = []
        failed = false
        problem = nil
        idTaken = false
        needsHome = false
        going = false
    }

    // ---------- deploying, with each step shown ----------

    static let allSteps = [("account", "Creating its account"), ("files", "Writing its files"), ("check", "Checking everything"), ("apps", "Installing its apps"), ("start", "Starting it")]

    func deploy() {
        if deploying { return }
        name = name.trimmingCharacters(in: .whitespacesAndNewlines)
        about = about.trimmingCharacters(in: .whitespacesAndNewlines)
        going = true
        deploying = true
        failed = false
        problem = nil
        issues = []
        needsHome = false
        idTaken = false
        badPart = nil
        steps = Self.allSteps.filter { $0.0 != "account" || spec == nil }.map { CreateStep($0.0, $0.1) }
        Task {
            let made = await run()
            deploying = false
            if let made { done = made } else { failed = true; Feel.warn() }
        }
    }

    private func mark(_ key: String, _ state: CreateStepState, _ detail: String? = nil) {
        guard let at = steps.firstIndex(where: { $0.key == key }) else { return }
        withAnimation(.snappy(duration: 0.25)) {
            for (i, s) in steps.enumerated() where i < at && s.state != .bad { if s.state != .done { s.state = .done; s.detail = "" } }
            let step = steps[at]
            if step.state != state { step.state = state; if state == .run { Feel.tick() } }
            if let detail { step.detail = detail }
        }
    }

    private func fail(_ key: String, _ text: String, _ lines: [String] = []) -> SiliconSpec? {
        mark(key, .bad)
        withAnimation(.snappy(duration: 0.25)) { problem = text; issues = lines }
        return nil
    }

    private func run() async -> SiliconSpec? {
        var s = spec
        if s == nil {
            mark("account", .run)
            do {
                if let there = await alreadyMade() { s = there } else {
                    let body = JSON.of(["handle": handle, "displayName": name, "description": about, "timezone": TimeZone.current.identifier, "pfpSeed": seed, "advanced": more.advanced])
                    s = SiliconSpec(try await approved { try await self.api.post("/api/silicons", body) })
                }
            } catch {
                let e = error as? ApiError
                if e?.offline == true { maybeMade = true }
                needsHome = e?.code == "home_not_ready"
                idTaken = e?.code == "exists"
                if let at = e?.at { badPart = at }
                return fail("account", error.saying)
            }
            spec = s
            // The seed Beetle kept is the one its creature is drawn from (it picks another for a grey one).
            if let kept = s?.seed, !kept.isBlank { seed = kept }
            Task { await Beetle.repo.loadRail(); await Beetle.repo.loadSilicons() }
            if let data = photoData, let h = s?.handle {
                do {
                    let mime = photoMime ?? "image/jpeg"
                    s = SiliconSpec(try await approved { try await self.api.upload("/api/silicons/\(h.enc)/photo", mime: mime, name: "photo", data: data, method: "PUT") })
                    spec = s
                } catch {
                    notice = "\((error as? ApiError)?.message ?? "Its photo couldn’t be saved.") You can add it later on its page."
                }
            }
        }
        guard var made = s else { return fail("account", "Beetle didn’t make it. Try again.") }
        let base = "/api/silicons/\(made.handle.enc)"
        // Its apps are said only when they were picked: the usual ones come with its base.
        if resume == nil && pickedApps {
            do { made = SiliconSpec(try await api.patch(base, .of(["apps": JSON.array(apps.map { .string($0) })]))); spec = made } catch { return fail("files", error.saying) }
        }
        mark("files", .run)
        ran = false
        let follow = Task { [weak self] in
            for await ev in Beetle.api.stream("\(base)/events") {
                guard let self, !Task.isCancelled else { return }
                guard ev.type == "deploy", let step = ev.so("step") else { continue }
                if step == "done" { self.ran = true; continue }
                let detail = ev.s("detail")
                let app = step == "apps" && detail.hasPrefix("Installing ")
                    ? String(detail.dropFirst("Installing ".count)).trimmingCharacters(in: .whitespaces).replacingOccurrences(of: "…", with: "") : nil
                self.mark(step, .run, app)
            }
        }
        let r: JSON
        do {
            r = try await approved { try await self.api.request("POST", "\(base)/deploy", .object([:]), slow: true) }
        } catch {
            // The line dropped while it was deploying: it may have got there all the same.
            let there = (error as? ApiError)?.offline == true ? await settled(base) : nil
            follow.cancel()
            if let there { finished(); return there }
            return fail(steps.first { $0.state == .run }?.key ?? "files", error.saying)
        }
        follow.cancel()
        if !r.b("ok") {
            let lines = r["check"]["issues"].array.compactMap { $0.so("message") }.prefix(4)
            return fail("check", "Its files didn’t pass the check, so it wasn’t started.", Array(lines))
        }
        finished()
        let missing = r["apps"].array.filter { $0.isObject && !$0.b("ok") }.compactMap { $0.so("app") }
        if !missing.isEmpty { missed = "It’s running, but \(missing.map { SiliconApps.name($0) }.joined(separator: ", ")) couldn’t be installed." }
        return r.opt("silicon", SiliconSpec.init) ?? made
    }

    private func finished() {
        withAnimation(.snappy(duration: 0.25)) { for s in steps { s.state = .done; s.detail = "" } }
    }

    /// One this Mac asked for and never heard back about: it is there to deploy, not to make again.
    private func alreadyMade() async -> SiliconSpec? {
        guard maybeMade, let j = try? await api.get("/api/silicons/\(handle.enc)") else { return nil }
        let s = SiliconSpec(j)
        return s.stage == "setup" && s.role == "custodian" ? s : nil
    }

    /// After a dropped line: whether the deploy finished anyway (asked a few times, a little apart).
    private func settled(_ base: String) async -> SiliconSpec? {
        for _ in 0..<6 {
            try? await Task.sleep(nanoseconds: 2_500_000_000)
            guard let j = try? await api.get(base) else { continue }
            let now = SiliconSpec(j)
            if now.stage == "deployed" && (ran || now.status?.state == "running") { return now }
        }
        return nil
    }

    // ---------- the one approval Silicon Accounts may ask for ----------

    /// Runs `block`; when Accounts needs the carbon's approval first, asks for it and runs it once more.
    private func approved(_ block: @escaping () async throws -> JSON) async throws -> JSON {
        do { return try await block() } catch let e as ApiError where e.code == "needs_account_approval" {
            guard await askApproval() else { throw e }
            return try await block()
        }
    }

    private func askApproval() async -> Bool {
        let a = CreateApproval()
        approval = a
        let ok = await withCheckedContinuation { (c: CheckedContinuation<Bool, Never>) in
            a.waiting = c
            beginApproval()
        }
        a.job?.cancel()
        approval = nil
        return ok
    }

    func beginApproval() {
        guard let a = approval else { return }
        a.job?.cancel()
        a.problem = nil
        a.code = nil
        a.job = Task { [api] in
            do {
                let d = try await api.post("/api/auth/manage/start", .object([:]))
                a.link = d.so("verification_uri_complete") ?? d.so("verification_uri")
                a.code = d.so("user_code")
                let until = Date().addingTimeInterval(Double(d.io("expires_in") ?? 600))
                let every = UInt64(max(2, d.io("interval") ?? 5)) * 1_000_000_000
                while Date() < until {
                    try await Task.sleep(nanoseconds: every)
                    let r: JSON
                    do { r = try await api.post("/api/auth/manage/poll", .of(["handle": d.so("handle")])) } catch let e as ApiError where e.offline { continue }
                    if r.so("status") == "done" { Feel.success(); a.answer(true); return }
                }
                a.code = nil
                a.problem = "That approval expired."
            } catch {
                if error is CancellationError { return }
                a.code = nil
                a.problem = error.saying
            }
        }
    }

    func closeApproval() { approval?.answer(false) }
}
