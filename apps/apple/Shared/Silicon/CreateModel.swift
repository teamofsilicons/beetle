import SwiftUI
import Observation
import ImageIO
import UniformTypeIdentifiers

// Making a silicon, as the web does (web/create.js): one page to say who it is, then
// Create. Everything else is the usual set, and "Advanced" opens it on the same page: each mind's
// model, prompts and DNA, and apps. What is typed is kept until the silicon is made, through leaving
// the page and through a create that fails.

/// A new silicon's id, by the rules Silicon Accounts and Beetle's web have for it (web/create.js).
enum SiliconId {
    /// The one thing about an id people can't guess: it is public, and it is for good.
    static let hint = "It can’t be changed later."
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
    static func photo(_ data: Data) -> (data: Data, mime: String, image: NativeImage)? {
        guard let src = CGImageSourceCreateWithData(data as CFData, nil), CGImageSourceGetCount(src) > 0 else { return nil }
        let mime = (CGImageSourceGetType(src) as String?).flatMap { UTType($0)?.preferredMIMEType } ?? ""
        guard let small = Pictures.decode(data, pixels: 1024) else { return nil }
        if photoTypes.contains(mime) && data.count <= photoMax { return (data, mime, small) }
        let still = small.still
        for quality in [0.86, 0.7, 0.5] {
            if let jpeg = still.jpeg(quality), jpeg.count <= photoMax { return (jpeg, "image/jpeg", still) }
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
    @ObservationIgnored private let api = Beetle.api
    @ObservationIgnored private let repo = Beetle.repo
    let resume: String?

    var page: Int
    private(set) var name = ""
    private(set) var handle = ""
    private(set) var about = ""
    @ObservationIgnored private var touched = false

    /// Its creature, kept through Back and Continue: the server draws the same one from this seed.
    private(set) var seed = Creature.newSeed()
    private(set) var photo: NativeImage?
    @ObservationIgnored private var photoData: Data?
    @ObservationIgnored private var photoMime: String?

    private(set) var hint = ""
    /// The id is a line to read; its field shows for who wants another, and when the one from the name can't be had.
    var idOpen = false
    private(set) var hintTone = CreateHintTone.plain
    private(set) var idOk = false
    var canContinue: Bool { !name.isBlank && idOk }

    // ---------- the full version ----------

    var adv = Advanced()
    var advancedOpen = false
    private(set) var blueprint: Blueprint?
    private(set) var homeModels: JSON?
    private(set) var advancedProblem: String?
    /// The part of it a refused create was about: "models", "parts" or "apps".
    private(set) var wrong: String?

    /// The one being filled in, until its silicon is made.
    private final class Form { var kept: CreateModel?, aside: CreateModel? }
    @ObservationIgnored private static let forms = Each { Form() }
    private static var kept: CreateModel? { get { forms.now.kept } set { forms.now.kept = newValue } }
    static func current(resume: String?) -> CreateModel {
        if resume != nil { return CreateModel(resume: resume) }
        if let k = kept, k.spec == nil { return k }
        let m = CreateModel(resume: nil)
        kept = m
        return m
    }
    /// Starting over: what was written goes, and what was being written before a silicon's request came back.
    static func forget() { kept = aside; aside = nil }

    /// What a silicon asked for (SiliconAsks.swift) is on this form, to be changed before it is made.
    private(set) var request: (id: String, by: String)?
    private static var aside: CreateModel? { get { forms.now.aside } set { forms.now.aside = newValue } }
    static func fill(_ form: JSON, photo: Data?, request: String, by: String) {
        if let k = kept, k.request == nil, k.spec == nil, k.changed { aside = k }
        let m = CreateModel(resume: nil)
        m.request = (request, by)
        m.touched = true
        m.name = form.s("name"); m.handle = form.s("handle"); m.about = form.s("about")
        if let s = form.so("seed")?.nilIfBlank { m.seed = s }
        if let photo { m.pick(photo) }
        m.adv = Advanced(form["advanced"])
        m.advancedOpen = m.adv != Advanced()
        m.onId()
        kept = m
    }
    var changed: Bool { !name.isBlank || !about.isBlank || photo != nil || adv != Advanced() }

    /// One the carbon has already, brought into this Home: only deployed.
    func bring(_ s: SiliconSpec) { spec = s; page = 2; deploy() }

    func loadAdvanced() async {
        guard blueprint == nil || homeModels == nil else { return }
        advancedProblem = nil
        do {
            async let b = api.get("/api/blueprint")
            async let m = api.get("/api/home/models")
            let (bp, got) = try await (b, m)
            if repo.home == nil { _ = await repo.loadHome() }
            let print = Blueprint(bp)
            minds = parts(print)
            homeModels = got
            blueprint = print
        } catch {
            // A Beetle from before this has no full version.
            advancedProblem = (error as? ApiError)?.absent == true ? "This Beetle can’t set these before the silicon is made. Change them on its page after." : error.saying
        }
    }
    func fixed(_ part: String) { if wrong == part { wrong = nil } }

    /// Its prompts and DNA, kept on the form. A part Beetle can't use is refused as it is added, not once all is filled in.
    private(set) var minds: MindsStore?
    private func parts(_ bp: Blueprint) -> MindsStore {
        MindsStore(adv.view(bp)) { [weak self] e, _ in
            guard let self else { throw CancellationError() }
            var next = self.adv
            next.take(e, bp)
            if !e.dna.isEmpty {
                do { try await self.api.post("/api/blueprint/check", .of(["advanced": next.json ?? .object([:])])) } catch let err as ApiError where err.status == 400 { throw err } catch {}
            }
            self.adv.take(e, bp)
            self.fixed("parts")
            return self.adv.view(bp)
        }
    }
    func resetParts() {
        guard let bp = blueprint else { return }
        adv.resetParts()
        minds?.typed = [:]
        minds?.took(adv.view(bp))
    }

    /// Its prompts and DNA as they were in `was`: what "Undo" does.
    func putParts(_ was: Advanced) {
        guard let bp = blueprint else { return }
        adv = adv.parts(of: was)
        minds?.took(adv.view(bp))
    }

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
    /// The organization it will belong to, and who in it can use it; nil for an individual's.
    let org = Beetle.repo.me?.org
    var use = OrgUse()
    /// Its id in full, whoever's it is.
    func full(_ v: String) -> String { "si:\(v)\(org.map { ".\($0.id)" } ?? "")" }
    /// The admin in whose name it would be made is signed in nowhere: it was asked for instead.
    private(set) var asked = false
    /// The id was taken after all: back to the first page to pick another.
    private(set) var idTaken = false
    private(set) var approval: CreateApproval?
    /// Deployed and running: the screen opens its chat.
    private(set) var done: SiliconSpec?
    var notice: String?
    /// Said once it is live, in place of the hello: the apps that couldn't be installed.
    @ObservationIgnored private(set) var missed: String?

    @ObservationIgnored private var seq = 0
    @ObservationIgnored private var checking: Task<Void, Never>?
    @ObservationIgnored private var refusedAt: String?
    /// Nothing was refused, Beetle only didn't answer: the steps stay, and trying again goes on from there.
    private(set) var unfinished = false
    /// Waits for its two long requests, whatever the line does (Shared/Core/Making.swift).
    @ObservationIgnored private lazy var making = Making(ask: { [weak self] method, path, body, slow in
        guard let self else { throw CancellationError() }
        return try await self.approved { try await self.api.request(method, path, body, slow: slow) }
    }, said: { [weak self] in self?.noted($0) })

    init(resume: String?) {
        self.resume = resume
        page = resume != nil ? 2 : 1
        loading = resume != nil
    }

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
        if v.isEmpty { if name.isBlank { hinted("") } else { idOpen = true; hinted("Give it an id too. \(SiliconId.hint)") }; return }
        if !touched, v.count < 3 { hinted("Its id needs at least 3 letters or numbers."); return }
        if !SiliconId.valid(v) { idOpen = true; hinted(SiliconId.invalid, .bad); return }
        hinted("Checking…")
        let mine = seq
        checking = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 350_000_000)
            guard let self, !Task.isCancelled else { return }
            do {
                let r = try await self.api.get("/api/ids/available?id=\("si:\(v)".enc)")
                guard mine == self.seq else { return }
                self.idOk = r["available"].boolOrNil != false
                if self.idOk { self.hinted("\(self.full(v)) is free. \(SiliconId.hint)", .good) } else { self.idOpen = true; self.hinted(r.so("message") ?? "\(self.full(v)) is taken. Try another.", .bad) }
            } catch {
                guard mine == self.seq, !(error is CancellationError) else { return }
                self.idOk = true                                 // it is checked again when the account is made
                self.hinted("\(self.full(v)) couldn’t be checked right now. It’s checked again when you create it.")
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

    /// Create: the page turns to its steps, and back if it was refused before anything was made.
    func create() {
        name = name.trimmingCharacters(in: .whitespacesAndNewlines)
        about = about.trimmingCharacters(in: .whitespacesAndNewlines)
        wrong = nil
        page = 2
        deploy()
    }

    /// Refused before anything was made: back to the form with the reason, beside what it is about.
    private func refused(_ at: String?) {
        if idTaken { idOk = false; idOpen = true; hinted(problem ?? "\(full(handle)) is taken. Try another.", .bad); problem = nil }
        wrong = Advanced.part(at)
        if wrong != nil { advancedOpen = true }
        steps = []
        failed = false
        page = 1
    }

    /// Back to the form, from steps that stopped before its account was there.
    func edit() {
        guard !deploying, spec == nil, resume == nil else { return }
        problem = nil
        refused(nil)
    }

    // ---------- deploying, with each step shown ----------

    static let allSteps = [("account", "Creating its account"), ("files", "Writing its files"), ("check", "Checking everything"), ("apps", "Installing its apps"), ("start", "Starting it")]

    func deploy() {
        if deploying { return }
        deploying = true
        failed = false
        problem = nil
        issues = []
        needsHome = false
        idTaken = false
        unfinished = false
        steps = Self.allSteps.filter { $0.0 != "account" || spec == nil }.map { CreateStep($0.0, $0.1) }
        Task {
            let made = await run()
            deploying = false
            if let made { done = made } else if asked { AskSilicon.now.sent(name); steps = [] } else {
                failed = true
                Feel.warn()
                if spec == nil, resume == nil, !unfinished { refused(refusedAt) }
            }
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

    /// A word beside the step that runs; "" takes it away again.
    private func noted(_ text: String) {
        guard let step = steps.first(where: { $0.state == .run }), !text.isEmpty || step.detail == Making.trying else { return }
        withAnimation(.snappy(duration: 0.25)) { step.detail = text }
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
                let body = JSON.of(["request": request?.id, "handle": handle, "displayName": name, "description": about, "timezone": TimeZone.current.identifier, "pfpSeed": seed, "advanced": adv.json ?? (request == nil ? nil : .null), "use": org == nil ? nil : use.json])
                let got = try await making.account(org.map { "\(handle).\($0.id)" } ?? handle, body)
                if got["request"].isObject { asked = true; Self.forget(); Task { await SiliconAsks.shared.load() }; return nil }
                s = SiliconSpec(got)
            } catch {
                let e = error as? ApiError
                unfinished = Making.unfinished(error)
                needsHome = e?.code == "home_not_ready"
                idTaken = e?.code == "exists"
                refusedAt = e?.at
                return fail("account", error.saying)
            }
            spec = s
            Self.forget()                                        // it exists now, with all of this
            // The seed Beetle kept is the one its creature is drawn from (it picks another for a grey one).
            if let kept = s?.seed, !kept.isBlank { seed = kept }
            Task { await repo.loadRail(); await repo.loadSilicons() }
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
        guard let made = s else { return fail("account", "Beetle didn’t make it. Try again.") }
        let base = "/api/silicons/\(made.handle.enc)"
        mark("files", .run)
        let follow = Task { [weak self] in
            for await ev in api.stream("\(base)/events") {
                guard let self, !Task.isCancelled else { return }
                guard ev.type == "deploy", let step = ev.so("step") else { continue }
                if step == "done" { continue }
                let detail = ev.s("detail")
                let app = step == "apps" && detail.hasPrefix("Installing ")
                    ? String(detail.dropFirst("Installing ".count)).trimmingCharacters(in: .whitespaces).replacingOccurrences(of: "…", with: "") : nil
                self.mark(step, .run, app)
            }
        }
        let r: JSON
        do {
            r = try await making.deploy(made.handle, was: made.stage == "deployed" ? made.raw.so("deployedAt") : nil)
        } catch {
            follow.cancel()
            return fail(steps.first { $0.state == .run }?.key ?? "files", error.saying)
        }
        follow.cancel()
        if !r.b("ok") {
            let lines = r["check"]["issues"].array.compactMap { $0.so("message") }.prefix(4)
            return fail("check", "Its files didn’t pass the check, so it wasn’t started.", Array(lines))
        }
        finished()
        let missing = r["apps"].array.filter { $0.isObject && !$0.b("ok") }.compactMap { $0.so("app") }
        if !missing.isEmpty { missed = "It’s running, but \(missing.map(SiliconWords.app).joined(separator: ", ")) couldn’t be installed." }
        return r.opt("silicon", SiliconSpec.init) ?? made
    }

    private func finished() {
        withAnimation(.snappy(duration: 0.25)) { for s in steps { s.state = .done; s.detail = "" } }
    }

    // ---------- the one approval Silicon Accounts may ask for ----------

    /// Runs `block`; when Accounts needs the carbon's approval first, asks for it and runs it once more.
    func approved(_ block: @escaping () async throws -> JSON) async throws -> JSON {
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
