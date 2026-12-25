import XCTest
@testable import Beetle

/// The one interface every app draws (docs/standard-interface.md), with that page's own three examples.
final class StandardTests: XCTestCase {
    private func json(_ text: String) -> JSON { JSON.parse(text)! }
    private func standard(_ text: String) -> Standard {
        var s = Standard()
        s.read(.of(["version": 12, "scope": "group", "standard": json(text), "storage": JSON.object([:]), "readAt": 31]))
        return s
    }

    func testTheExamplesReadAsWritten() {
        let trip = standard(Self.trip), todos = standard(Self.todos), run = standard(Self.run)
        XCTAssertEqual(trip.theme["accent"], "violet")
        XCTAssertEqual(trip.hidden, ["model"])
        XCTAssertEqual(trip.buttons("header").count, 1)
        XCTAssertEqual(trip.buttons("message").first?.tells, true)
        XCTAssertEqual(todos.banners.map(\.id), ["launch"])
        XCTAssertEqual(todos.buttons("header").map(\.id), ["todos"])
        XCTAssertEqual(run.buttons("composer").first?.opens, "run")
    }

    func testAListChangesAtOnceAndTakesWhatOthersDo() {
        var s = standard(Self.todos)
        let list = s.panel("todos")!.layout.children[0]
        XCTAssertEqual(list.type, "list")
        s.put("todos", json(#"[{"id":"k3v9","text":"Book the hall","detail":"before Friday","checked":false,"by":"c:ana"}]"#), mark: 32)
        let add = s.add("todos", list, "Buy flowers", by: "c:me")
        s.start(add)
        XCTAssertEqual(s.rows(list).map(\.text), ["Book the hall", "Buy flowers"])
        let tick = s.check("todos", list, "k3v9", true)
        s.start(tick)
        XCTAssertTrue(s.rows(list)[0].checked)
        // Someone else's change comes under what is still on its way; an older one is dropped.
        s.put("todos", json(#"[{"id":"zz","text":"From another","checked":false}]"#), mark: 40)
        XCTAssertEqual(s.rows(list).map(\.text), ["From another", "Buy flowers"])
        s.put("todos", JSON.array([]), mark: 35)
        XCTAssertEqual(s.rows(list).count, 2)
        s.finish(tick.id)
        s.finish(add.id, json(#"{"ok":true,"storage":{"todos":[{"id":"zz","text":"From another"},{"id":"q","text":"Buy flowers"}]},"marks":{"todos":41}}"#))
        XCTAssertEqual(s.rows(list).map(\.id), ["zz", "q"])
        XCTAssertTrue(s.going.isEmpty)
        // What is posted for it.
        XCTAssertEqual(add.body["do"].string, "add")
        XCTAssertEqual(add.body["panel"].string, "todos")
        XCTAssertEqual(add.body["part"].string, "week")
        XCTAssertEqual(add.body["version"].int, 12)
        XCTAssertFalse(add.body.s("item").isEmpty)
        s.put("todos", .null, mark: 50)
        XCTAssertTrue(s.rows(list).isEmpty)
    }

    func testAFormKeepsOnlyWhatFits() {
        var s = standard(Self.run)
        let parts = s.panel("run")!.layout.children
        XCTAssertEqual(s.picked(parts[1]), "15")
        XCTAssertTrue(s.on(parts[2]))
        XCTAssertEqual(s.numbers(parts[0]), [3, 5, 0, 4])
        s.put("goal", "99", mark: 40)
        XCTAssertEqual(s.picked(parts[1]), "15", "not one of the choices")
        s.put("remind", "yes", mark: 40)
        XCTAssertTrue(s.on(parts[2]), "not a yes or no")
        s.start(s.set("run", parts[1], "25"))
        XCTAssertEqual(s.picked(parts[1]), "25")
    }

    func testASidebarNeedsNoButtonBesideTheMessages() {
        let s = standard(#"{"theme":{},"hidden":[],"actions":[],"panels":[{"id":"p","title":"Plan","place":"sidebar","layout":{"type":"text","text":"hi"}}]}"#)
        XCTAssertEqual(s.sidebars.map(\.id), ["p"])
        XCTAssertEqual(s.buttons("header").first?.opens, "p")
        XCTAssertTrue(s.buttons("header", beside: true).isEmpty)
    }

    func testWhatIsSaidOfATap() {
        XCTAssertEqual(Standard.said(json(#"{"ok":true,"told":true,"by":"si:scout"}"#), name: "Scout", pressed: true), "Sent to Scout")
        // A tick or a choice shows itself.
        XCTAssertNil(Standard.said(json(#"{"ok":true,"told":true,"by":"si:scout"}"#), name: "Scout", pressed: false))
        // It is starting: said of a tick as well as of a button.
        for pressed in [true, false] {
            XCTAssertEqual(Standard.said(json(#"{"ok":true,"told":true,"later":true}"#), name: "Scout", pressed: pressed), "Scout is starting. It will hear this.")
            XCTAssertEqual(Standard.said(json(#"{"ok":true,"told":false,"why":"Scout is paused."}"#), name: "Scout", pressed: pressed), "Scout is paused.")
        }
        XCTAssertNil(Standard.said(json(#"{"ok":true,"told":false}"#), name: nil, pressed: true))
    }

    func testAnOpenPanelChangesAsItsSiliconChangesIt() {
        var s = standard(Self.trip)
        let packed = s.panel("trip")!.layout.children[1]
        XCTAssertEqual(s.number(packed), 0.4)
        s.put("packed", 0.9, mark: 40)
        s.put("gate", "Gate 12", mark: 41)
        XCTAssertEqual(s.number(packed), 0.9)
        XCTAssertEqual(s.text(s.panel("trip")!.layout.children[0].children[1].children[1]), "Gate 12")
        // Described anew: the same panel, with what it holds now.
        s.read(.of(["version": 13, "scope": "carbon", "readAt": 42, "storage": JSON.of(["packed": 0.95]),
                    "standard": json(#"{"theme":{},"hidden":[],"actions":[],"panels":[{"id":"trip","title":"Goa, day 2","place":"sheet","layout":{"type":"progress","key":"packed","value":0}}]}"#)]))
        XCTAssertEqual(s.panel("trip")?.title, "Goa, day 2")
        XCTAssertEqual(s.number(s.panel("trip")!.layout), 0.95)
    }

    @MainActor
    func testEveryIconOfTheExamplesIsHere() {
        for name in ["airplane-tilt", "bookmark-simple", "airplane-takeoff", "car", "list-checks", "rocket-launch", "person-simple-run", "squares-four"] {
            XCTAssertNotNil(Ph.named(name), name)
        }
    }

    func testUnknownThingsAreSkippedNotShown() {
        let s = standard(#"{"theme":{"accent":"blue","odd":"x"},"hidden":["nothing"],"actions":[{"id":"x","place":"moon","tells":true},{"id":"y","place":"header"}],"panels":[{"id":"p","title":"P","place":"sidebar","layout":{"type":"hologram","children":[{"type":"text","text":"hi"}]}},{"id":"q","place":"cupboard","layout":{"type":"col"}}]}"#)
        XCTAssertTrue(s.actions.isEmpty)
        XCTAssertEqual(s.panels.map(\.id), ["p"])
        XCTAssertEqual(s.panels[0].layout.children.count, 1, "an unknown part's children are still drawn")
        XCTAssertEqual(s.theme.count, 1)
        XCTAssertEqual(s.buttons("header").first?.opens, "p", "a panel nothing opens gets a button")
    }

    static let trip = """
    {
     "theme": {
      "accent": "violet",
      "bubble": "violet"
     },
     "hidden": [
      "model"
     ],
     "actions": [
      {
       "id": "trip",
       "label": "Trip",
       "icon": "airplane-tilt",
       "place": "header",
       "opens": "trip"
      },
      {
       "id": "save",
       "label": "Save to trip",
       "icon": "bookmark-simple",
       "place": "message",
       "tells": true
      }
     ],
     "panels": [
      {
       "id": "trip",
       "title": "Goa",
       "icon": "airplane-tilt",
       "place": "sheet",
       "layout": {
        "type": "col",
        "gap": 16,
        "children": [
         {
          "type": "row",
          "gap": 12,
          "align": "center",
          "children": [
           {
            "type": "icon",
            "icon": "airplane-takeoff",
            "size": 28,
            "color": "violet"
           },
           {
            "type": "col",
            "gap": 2,
            "grow": true,
            "children": [
             {
              "type": "text",
              "text": "6E 512 to Goa",
              "weight": "bold",
              "size": 17
             },
             {
              "type": "text",
              "key": "gate",
              "text": "Gate not announced yet",
              "color": "muted"
             }
            ]
           }
          ]
         },
         {
          "type": "progress",
          "key": "packed",
          "value": 0.4,
          "color": "violet",
          "label": "Packed"
         },
         {
          "type": "divider"
         },
         {
          "type": "row",
          "gap": 8,
          "children": [
           {
            "type": "button",
            "id": "leaving",
            "label": "Leaving now",
            "icon": "car",
            "style": "fill",
            "tells": true,
            "closes": true,
            "grow": true
           },
           {
            "type": "button",
            "id": "ask",
            "label": "What’s left?",
            "style": "soft",
            "sends": "What do I still need to pack?",
            "closes": true,
            "grow": true
           }
          ]
         }
        ]
       }
      }
     ]
    }
    """
    static let todos = """
    {
     "theme": {},
     "hidden": [],
     "actions": [
      {
       "id": "todos",
       "label": "To-dos",
       "icon": "list-checks",
       "place": "header",
       "opens": "todos"
      }
     ],
     "panels": [
      {
       "id": "todos",
       "title": "To-dos",
       "icon": "list-checks",
       "place": "sidebar",
       "layout": {
        "type": "tabs",
        "id": "when",
        "labels": [
         "This week",
         "Later"
        ],
        "children": [
         {
          "type": "list",
          "id": "week",
          "key": "todos",
          "check": true,
          "add": "Add a to-do",
          "remove": true,
          "empty": "Nothing left this week"
         },
         {
          "type": "list",
          "id": "later",
          "key": "later",
          "add": "Something for later",
          "remove": true,
          "empty": "Nothing here yet",
          "tells": true
         }
        ]
       }
      },
      {
       "id": "launch",
       "title": "Launch",
       "place": "banner",
       "layout": {
        "type": "row",
        "gap": 8,
        "align": "center",
        "children": [
         {
          "type": "icon",
          "icon": "rocket-launch",
          "color": "orange"
         },
         {
          "type": "text",
          "key": "launch",
          "text": "Launch is on Friday",
          "weight": "medium"
         }
        ]
       }
      }
     ]
    }
    """
    static let run = """
    {
     "theme": {
      "accent": "green"
     },
     "hidden": [],
     "actions": [
      {
       "id": "log",
       "label": "Log a run",
       "icon": "person-simple-run",
       "place": "composer",
       "opens": "run"
      }
     ],
     "panels": [
      {
       "id": "run",
       "title": "Running",
       "icon": "person-simple-run",
       "place": "sheet",
       "layout": {
        "type": "col",
        "gap": 14,
        "children": [
         {
          "type": "chart",
          "key": "km",
          "kind": "bars",
          "values": [
           3,
           5,
           0,
           4
          ],
          "labels": [
           "M",
           "T",
           "W",
           "T"
          ],
          "color": "green",
          "height": 90
         },
         {
          "type": "select",
          "id": "goal",
          "key": "goal",
          "label": "Weekly goal",
          "value": "15",
          "tells": true,
          "options": [
           {
            "value": "10",
            "label": "10 km"
           },
           {
            "value": "15",
            "label": "15 km"
           },
           {
            "value": "25",
            "label": "25 km"
           }
          ]
         },
         {
          "type": "toggle",
          "id": "remind",
          "key": "remind",
          "text": "Remind me",
          "detail": "The evening before",
          "checked": true,
          "tells": true
         },
         {
          "type": "input",
          "id": "note",
          "label": "How was it?",
          "placeholder": "5 km, easy",
          "lines": 2,
          "button": "Log it"
         }
        ]
       }
      }
     ]
    }
    """
}
