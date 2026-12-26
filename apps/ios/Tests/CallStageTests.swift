import XCTest
@testable import Beetle

/// With somebody in a browser: a Beetle, a Ring and a LiveKit of this machine, and Chrome with a made-up camera, where BEETLE_STAGE
/// says. This phone is Bo; the browser is Ana, or Bo's other device. Its camera is made up as well (FakeCamera), its microphone stays shut.
@MainActor
class StageCase: XCTestCase {
    private(set) var control = ""

    override func setUp() async throws {
        guard let at = ProcessInfo.processInfo.environment["BEETLE_STAGE"], at.hasPrefix("http://127.0.0.1:") else { throw XCTSkip("No stage to try this on") }
        control = at
        let said = try await run("return { url: st.host.url, sid: st.sids.phone }")
        let base = said.s("url")
        XCTAssertTrue(base.hasPrefix("http://127.0.0.1:") || base.hasPrefix("http://localhost:"))
        UserDefaults.standard.set(base, forKey: "beetle-backend-url")
        FakeCamera.forced = true
        Calls.noMic = true
        Beetle.repo.stopFeed()      // the one of whoever was signed in here before
        Beetle.repo.adopt(SignIn(base: base, sid: said.s("sid"), accountId: "c:bo"))
        Beetle.prefs.agreeToCalls(Beetle.store.owner)
        Beetle.foreground = true
        Beetle.repo.startFeed()
        try await until("the feed is open") { Beetle.repo.railLoaded && Beetle.repo.item("c:c:ana::c:bo") != nil }
        try await Beetle.api.put("/api/phone/devices/\(Beetle.prefs.deviceId.enc)", .of(["name": "iPhone 18 Pro", "platform": "ios"]))
    }

    override func tearDown() async throws {
        FakeCamera.forced = false
        Calls.noMic = false
        UserDefaults.standard.removeObject(forKey: "beetle-backend-url")
    }

    @discardableResult func run(_ code: String) async throws -> JSON {
        var req = URLRequest(url: URL(string: control + "/run")!)
        req.httpMethod = "POST"; req.httpBody = Data(code.utf8); req.timeoutInterval = 60
        let (d, r) = try await URLSession.shared.data(for: req)
        let j = JSON.parse(String(decoding: d, as: UTF8.self)) ?? .null
        guard (r as? HTTPURLResponse)?.statusCode == 200 else { throw NSError(domain: "stage", code: 1, userInfo: [NSLocalizedDescriptionKey: j.s("error")]) }
        return j["value"]
    }

    func until(_ what: String, _ seconds: Double = 20, file: StaticString = #filePath, line: UInt = #line, _ ok: () -> Bool) async throws {
        let end = Date().addingTimeInterval(seconds)
        while !ok() {
            if Date() > end { XCTFail("still not: \(what)", file: file, line: line); throw CancellationError() }
            try await Task.sleep(for: .milliseconds(100))
        }
    }

}

@MainActor
final class CallStageTests: StageCase {
    private var calls: Calls { Beetle.calls }

    override func setUp() async throws {
        try await super.setUp()
        try await run("pages.ana ||= await st.open('ana'); return true")
    }

    override func tearDown() async throws {
        if calls.busy { calls.end() }
        for _ in 0..<40 where calls.now != nil { try? await Task.sleep(for: .milliseconds(200)) }
        if !control.isEmpty { _ = try? await run("for (const p of Object.values(pages)) await p.js(`document.querySelector('.call .hang')?.click()`).catch(() => {}); await wait(600); return true") }
        try await super.tearDown()
    }

    /// What Ana sees: how many cameras of others play in her browser.
    private func anaSees(_ n: Int) async throws { try await run("return await pages.ana.until('sees \(n)', `${SEES} === \(n)`)") }

    private func anaCalls(video: Bool = true) async throws {
        // Her browser may still be putting the last call away: pressed until it is on one.
        try await run("""
        await pages.ana.until('the last call is away', `!document.querySelector('.call')`); await steps.openChat(pages.ana, 'Bo Chen');
        for (let i = 0; i < 5; i += 1) {
          await steps.pressInChat(pages.ana, '\(video ? ".bt-video-call:not([hidden])" : ".bt-call:not(.bt-video-call)")');
          for (let j = 0; j < 20; j += 1) { if (await pages.ana.js(`!!document.querySelector('.call')`)) return true; await wait(100); }
        }
        throw new Error('her call button does nothing');
        """)
        try await until("it rings here") { self.calls.incoming != nil }
    }

    func testAVideoCallWithABrowser() async throws {
        try await anaCalls()
        XCTAssertEqual(calls.incoming?.video, true)
        XCTAssertEqual(FakeCamera.running, 0, "nothing opens a camera before it is answered")
        calls.answer(try XCTUnwrap(calls.incoming), camera: true)
        try await until("on the call, and she is seen") { self.calls.now?.joined == true && self.calls.seesVideo && self.calls.cameras.values.first?.track != nil }
        try await until("this camera runs") { self.calls.ownCamera != nil }
        try await anaSees(1)
        XCTAssertEqual(FakeCamera.running, 1)
        XCTAssertNotNil(calls.faces.first.flatMap { calls.feed(of: $0) }, "whose camera it is, is known by who they are in the room")

        // Off: she sees nothing of this phone, and its light is out. On again.
        calls.setCamera(false)
        try await until("the camera stopped") { FakeCamera.running == 0 }
        XCTAssertNil(calls.ownCamera)
        try await anaSees(0)
        calls.setCamera(true)
        try await anaSees(1)
        await calls.media.flipCamera()
        XCTAssertEqual(calls.ownCamera?.mirrored, false, "the one on the back is no mirror")

        // Beetle leaves the screen and comes back.
        calls.cameraLeaves()
        try await until("paused behind other apps") { FakeCamera.running == 0 }
        try await anaSees(0)
        XCTAssertTrue(calls.camera, "still wanted")
        calls.cameraReturns()
        try await anaSees(1)

        // What she sends stops; the call goes on.
        try await run("await steps.awake(pages.ana); await steps.cam(pages.ana); return true")
        try await until("she is not seen") { !self.calls.seesVideo }
        XCTAssertTrue(calls.busy)

        calls.end()
        try await until("hung up: the camera is dark") { FakeCamera.running == 0 }
        XCTAssertNil(calls.ownCamera)
        try await run("return await pages.ana.until('over for her too', `!(\(Self.on))`)")
    }

    private static let on = "document.querySelector('.call')?.dataset.phase === 'speaking'"

    func testAnsweredWithSoundOnlyNoCameraOpens() async throws {
        let before = FakeCamera.opened
        try await anaCalls()
        calls.answer(try XCTUnwrap(calls.incoming))
        try await until("she is seen") { self.calls.seesVideo }
        try await Task.sleep(for: .seconds(1.5))
        XCTAssertEqual(FakeCamera.opened, before)
        XCTAssertFalse(calls.camera)
        XCTAssertTrue(calls.now?.canVideo == true, "but it can be turned on")
        calls.end()
    }

    func testAVideoCallPlacedHereAndVoicemail() async throws {
        let rail = Rail(try await Beetle.api.get("/api/rail"))
        let item = try XCTUnwrap(rail.items.first { $0.accountId == "c:ana" })
        await calls.askVideo(item.key)
        XCTAssertTrue(calls.videoChats.contains(item.key))
        calls.place(key: item.key, title: item.name, who: item.who, group: false, video: true)
        try await run("return await pages.ana.until('it rings there', `!!document.querySelector('.ringing [aria-label$=\"with video\"]')`)")
        try await until("this camera runs while it rings") { FakeCamera.running == 1 && self.calls.ownCamera != nil }
        try await run("st.ring.voicemail(st.ring.last().ringid); return true")
        try await until("voicemail takes sound only") { self.calls.now?.phase == .voicemail && FakeCamera.running == 0 }
        XCTAssertFalse(calls.now?.canVideo == true)
        calls.end()
    }

    // ---------- given up while it is joined again ----------

    /// On a call with Ana whose connection dropped: Ring has given this phone its place back, and the answer is still on its way.
    private func rejoining() async throws -> String {
        try await anaCalls(video: false)
        calls.answer(try XCTUnwrap(calls.incoming))
        try await until("on the call") { self.calls.now?.joined == true && self.calls.now?.phase == .on }
        let ringid = try XCTUnwrap(calls.now?.ringid)
        try await run("st.ring.lates = 0; st.ring.late = (m, p) => { if (!p.endsWith('\(ringid)/media')) return null; st.ring.lates += 1; return new Promise((r) => { st.ring.go = r; }); }; return true")
        calls.media.onLost?()
        for _ in 0..<100 { if try await run("return st.ring.lates").int ?? 0 > 0 { return ringid }; try await Task.sleep(for: .milliseconds(100)) }
        XCTFail("not joined again")
        return ringid
    }

    private func answerNow() async throws { try await run("st.ring.late = null; st.ring.go(); return true") }

    /// Whether this phone is in the room of a call, as LiveKit has it.
    private func inRoom(_ ringid: String) async throws -> Bool {
        try await run("return (await st.ring.room('\(ringid)').catch(() => [])).filter((p) => p.identity === 'carbon:' + st.ring.accounts.get('c:bo').uuid + ':' + '\(calls.media.localIdentity?.split(separator: ":").last.map(String.init) ?? "-")').length").int ?? 0 > 0
    }

    func testHungUpWhileItIsJoinedAgainOpensNothing() async throws {
        _ = try await rejoining()
        calls.end()
        try await until("its room is let go of") { self.calls.media.state == .idle }
        var after: [CallMedia.State] = []
        calls.media.onState = { after.append($0) }
        defer { calls.media.onState = nil }
        try await answerNow()
        try await Task.sleep(for: .seconds(2.5))
        XCTAssertEqual(after, [], "no room, no microphone")
        XCTAssertTrue(calls.now == nil || calls.now?.words == "Call ended" && calls.now?.note == nil, calls.now?.note ?? "")
    }

    func testAnotherCallAnsweredWhileThisIsJoinedAgainKeepsItsRoom() async throws {
        let first = try await rejoining()
        // Cy calls, from no page: only this phone's side is looked at.
        try await run("""
        const at = `${st.host.url}/api/chats/${encodeURIComponent('c:c:bo::c:cy'.slice(2))}/call`;
        const r = await fetch(at, { method: 'POST', headers: { cookie: `beetle_sid=${st.sids.look}`, 'Content-Type': 'application/json', origin: st.host.url }, body: JSON.stringify({ client: 'look-1', name: 'look' }) });
        if (!r.ok) throw new Error(await r.text()); return true;
        """)
        // (On a call, another one rings on the system's screen.)
        try await until("Cy's rings here") { self.calls.ringing.contains { $0.ringid != first } }
        calls.answer(try XCTUnwrap(calls.ringing.last))
        try await until("on the call with Cy") { self.calls.now?.ringid != first && self.calls.now?.joined == true }
        let second = try XCTUnwrap(calls.now?.ringid)
        let there = try await inRoom(second)
        XCTAssertTrue(there)
        var after: [CallMedia.State] = []
        calls.media.onState = { after.append($0) }
        defer { calls.media.onState = nil }
        try await answerNow()
        try await Task.sleep(for: .seconds(2.5))
        XCTAssertEqual(after, [], "the room with Cy was not touched")
        let still = try await inRoom(second), old = try await inRoom(first)
        XCTAssertTrue(still)
        XCTAssertFalse(old, "this phone is in no room of the call it left")
        XCTAssertEqual(calls.now?.ringid, second)
        XCTAssertEqual(calls.now?.joined, true)
        XCTAssertNil(calls.now?.note)
    }

    /// A silicon that picks up first can't see: the camera waits for somebody who can.
    func testAVideoCallToAGroupKeepsItsCameraForAPerson() async throws {
        let rail = Rail(try await Beetle.api.get("/api/rail"))
        let item = try XCTUnwrap(rail.items.first { $0.isGroup && $0.name == "With Scout" })
        await calls.askVideo(item.key)
        calls.place(key: item.key, title: item.name, who: item.who, group: true, video: true)
        try await until("Scout is on it") { self.calls.faces.contains { $0.who.isSilicon } }
        try await until("this camera runs") { FakeCamera.running == 1 }
        try await Task.sleep(for: .seconds(2.5))
        XCTAssertEqual(calls.now?.canVideo, true)
        XCTAssertEqual(FakeCamera.running, 1, "still, with only a silicon there")
        try await run("await steps.answer(pages.ana); return true")
        try await until("Ana is on it, and seen") { self.calls.faces.count == 2 && self.calls.seesVideo }
        try await anaSees(1)
        calls.end()
        try await until("hung up: dark") { FakeCamera.running == 0 }
    }

    /// With only a silicon, on a Ring whose silicons see: this phone's camera is on in the room, and it is said that Scout sees it.
    func testAVideoCallWithOnlyASilicon() async throws {
        let rail = Rail(try await Beetle.api.get("/api/rail"))
        let item = try XCTUnwrap(rail.items.first { $0.accountId == "si:scout" })
        await calls.askVideo(item.key)
        guard calls.videoChats.contains(item.key) else { throw XCTSkip("The silicons of this stage see nothing") }
        calls.place(key: item.key, title: item.name, who: item.who, group: false, video: true)
        try await until("this camera runs") { FakeCamera.running == 1 && self.calls.ownCamera != nil && self.calls.now?.phase == .on }
        XCTAssertEqual(calls.sight, "Scout can see your video")
        XCTAssertFalse(calls.seesVideo, "nobody else's picture: Scout's face stays")
        let ringid = try XCTUnwrap(calls.now?.ringid)
        try await until("published") { self.calls.media.state == .connected }
        for i in 0..<50 {
            if try await run("return (await st.ring.room('\(ringid)')).some((p) => p.camera)").bool { break }
            if i == 49 { XCTFail("no camera in the room") }
            try await Task.sleep(for: .milliseconds(200))
        }
        calls.end()
        try await until("hung up: dark") { FakeCamera.running == 0 }
        // From an account that agreed to nothing of the kind, the same button asks first.
        Beetle.prefs.agreeToCalls(Beetle.store.owner, false)
        try await until("the last one is away") { self.calls.now == nil }
        calls.place(key: item.key, title: item.name, who: item.who, group: false, video: true)
        XCTAssertEqual(calls.card, .notice(.place(key: item.key, title: item.name, who: item.who, group: false, video: true)))
        calls.notNow()
        XCTAssertFalse(calls.busy)
    }

    func testACallSentToAnotherDeviceAndBack() async throws {
        try await anaCalls()
        calls.answer(try XCTUnwrap(calls.incoming), camera: true)
        try await until("this camera runs") { self.calls.ownCamera != nil && self.calls.now?.phase == .on }
        try await run("pages.other ||= await st.open('other', { face: null, name: 'other' }); return true")
        await calls.askDevices()
        for _ in 0..<20 where calls.targets.isEmpty { try await Task.sleep(for: .milliseconds(500)); await calls.askDevices() }
        let there = try XCTUnwrap(calls.targets.first, "Bo's other browser can take it")

        // Taken back, then turned down there, then taken.
        calls.send(to: there)
        XCTAssertEqual(calls.sent?.to.id, there.id, "said at once")
        try await run("return await pages.other.until('asked', `document.body.innerText.includes('Take your call here')`)")
        calls.takeBack()
        XCTAssertNil(calls.sent)
        try await run("return await pages.other.until('not asked any more', `!document.body.innerText.includes('Take your call here')`)")
        calls.send(to: there)
        try await run("return await pages.other.until('asked again', `document.body.innerText.includes('Take your call here')`)")
        try await until("Ring has it") { (self.calls.sent?.expiresInMs ?? 0) > 0 && self.calls.sent?.from.id.isEmpty == false }
        try await run("""
        const p = pages.other;
        await p.js(`[...document.querySelectorAll('button')].filter((b) => b.getClientRects().length).find((b) => /^(Take|Take it|Take call|Take it here)$/.test(b.innerText.trim()) || /take/i.test(b.getAttribute('aria-label') || ''))?.click()`);
        return await p.until('on there', ON);
        """)
        try await until("let go of here") { !self.calls.busy }
        XCTAssertTrue(calls.now?.words.hasPrefix("Moved to") == true, calls.now?.words ?? "gone")
        try await until("moved away: the camera is dark") { FakeCamera.running == 0 }
        try await run("return await pages.other.until('its camera is on there', `(window.__video || []).some((t) => t.readyState === 'live')`)")

        // Sent back here, muted there: this phone is asked, and takes it as it was.
        try await until("the screen of the old one is gone") { self.calls.now == nil }
        let at = try await Beetle.api.get("/api/calls")
        let ringid = try XCTUnwrap(at.list("calls", OnCall.init).first?.ringid)
        let me = try await run("""
        const r = await fetch(st.host.url + '/api/calls/devices', { headers: { cookie: `beetle_sid=${st.sids.other}` } }).then((x) => x.json());
        return r.devices.find((d) => d.name === 'iPhone 18 Pro') || r;
        """)
        XCTAssertTrue(me.b("reachable"), me.text)
        try await run("""
        const r = await fetch(`${st.host.url}/api/calls/\(ringid)/send`, { method: 'POST', headers: { cookie: `beetle_sid=${st.sids.other}`, 'Content-Type': 'application/json', origin: st.host.url }, body: JSON.stringify({ device: '\(me.s("id"))' }) });
        if (!r.ok) throw new Error(await r.text()); return true;
        """)
        try await until("asked here") { self.calls.offered?.ringid == ringid }
        XCTAssertEqual(CallStage.scene(calls), .offer)
        calls.takeOffer()
        try await until("its audio is here") { self.calls.now?.joined == true }
        try await until("with the camera as it was") { self.calls.ownCamera != nil && FakeCamera.running == 1 }
        try await anaSees(1)
        calls.end()
        try await until("hung up: dark") { FakeCamera.running == 0 }
    }
}
