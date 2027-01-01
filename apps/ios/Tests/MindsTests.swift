import XCTest
@testable import Beetle

/// What the maker of a silicon changed about its minds: only what differs from the blueprint is sent.
final class MindsTests: XCTestCase {
    private let bp = Blueprint(JSON.parse("""
    {
     "base": "beetle:classic",
     "minds": [
      {
       "name": "intuit",
       "model": "fast",
       "dna": [
        {
         "entry": "prompts/silicon.md",
         "kind": "file",
         "path": "prompts/silicon.md"
        },
        {
         "entry": "prompts/intuit.md",
         "kind": "file",
         "path": "prompts/intuit.md"
        }
       ]
      },
      {
       "name": "worker",
       "model": "code",
       "dna": [
        {
         "entry": "prompts/silicon.md",
         "kind": "file",
         "path": "prompts/silicon.md"
        }
       ]
      }
     ],
     "files": [
      {
       "path": "prompts/silicon.md",
       "text": "You are a silicon.",
       "kind": "prompt",
       "minds": [
        "intuit",
        "worker"
       ]
      },
      {
       "path": "prompts/intuit.md",
       "text": "Answer first.",
       "kind": "prompt",
       "minds": [
        "intuit"
       ]
      }
     ],
     "genes": [
      {
       "id": "beetle:guide",
       "title": "Guide",
       "description": "How things work",
       "default": true,
       "text": "# Guide"
      },
      {
       "id": "beetle:careful",
       "title": "Careful hands",
       "description": "Checks first",
       "default": false,
       "text": "# Careful"
      }
     ],
     "apps": {
      "core": [
       "silicon-accounts"
      ],
      "default": [
       "browser",
       "waveform"
      ]
     }
    }
    """)!)

    func testNothingChangedSendsNothing() {
        XCTAssertNil(Advanced().json)
        XCTAssertEqual(Advanced().view(bp), bp.view)
    }

    /// What did not change is left out: an explicit null is refused ("Give the files as { path: text }").
    func testAChangeSendsOnlyWhatChanged() {
        let parts = MindsEdit(dna: ["intuit": [MindPart(.words, "Be brief.")]]).json
        XCTAssertEqual(parts.object.map { Set($0.keys) }, ["dna"])
        XCTAssertEqual(MindsEdit(files: ["prompts/tone.md": "Warm."]).json.object.map { Set($0.keys) }, ["files"])
        XCTAssertEqual(MindsEdit(genes: []).json.object.map { Set($0.keys) }, ["genes"])
        XCTAssertEqual(JSON.of(["a": [String]().isEmpty ? nil : JSON.array([]), "b": JSON.null]), .object(["b": .null]))
    }

    func testModelsPartsAndAppsAndBackAgain() {
        var a = Advanced()
        let m = bp.view.minds[0]
        a.set(m.name, model: "code", options: MindOptions(effort: "high", fast: false), bp)
        XCTAssertEqual(a.modelsChanged, 1)
        XCTAssertEqual(a.view(bp).minds[0].model, "code")
        var parts = m.dna
        parts.append(MindPart(.words, "Be brief."))
        parts.append(MindPart(.file, "prompts/tone.md"))
        a.take(MindsEdit(dna: [m.name: parts], files: ["prompts/tone.md": "Warm."]), bp)
        XCTAssertTrue(a.view(bp).minds[0].changed)
        XCTAssertEqual(a.view(bp).file("prompts/tone.md")?.minds, [m.name])
        a.set(apps: bp.apps + ["calc"], bp)
        XCTAssertNotNil(a.json)
        a.take(MindsEdit(dna: [m.name: m.dna]), bp)
        XCTAssertFalse(a.view(bp).minds[0].changed)
        XCTAssertNil(a.minds[m.name]?.dna)
        XCTAssertEqual(a.minds[m.name]?.model, "code", "the model stays when the parts go back")
        a.resetModels()
        a.resetParts()
        a.set(apps: bp.apps.reversed(), bp)
        XCTAssertNil(a.json)
    }

    func testWhatADiffShows() {
        let d = LineDiff.of("a\nb\nc\nd\ne\nf\ng", "a\nb\nX\nd\ne\nf\ng\nh")
        XCTAssertEqual(d.filter { $0.kind == .gone }.map(\.text), ["c"])
        XCTAssertEqual(d.filter { $0.kind == .came }.map(\.text), ["X", "h"])
    }

    func testARefusalPointsAtItsSection() {
        XCTAssertEqual(Advanced.part("intuit.dna"), "parts")
        XCTAssertEqual(Advanced.part("worker.model"), "models")
        XCTAssertEqual(Advanced.part("apps"), "apps")
    }
}
