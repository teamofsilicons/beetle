using Beetle.Core;

namespace Beetle.Core.Tests;

/// <summary>A silicon asks for a new silicon: what the list, the chat and the create form make of it.</summary>
public class SiliconAskTests
{
    private static J Ask(string id, string state = "waiting", bool card = true, params (string, J?)[] more) => J.Obj([("id", id), ("at", "2027-01-02T03:00:00.000Z"), ("rev", 3), ("state", state), ("title", "Scout asks to make Pebble"), ("says", "You asked me."), ("card", card),
        ("silicon", J.Obj(("id", "si:scout"), ("name", "Scout"), ("handle", "scout"), ("uuid", "u-1"))), ("wish", J.Obj(("id", "si:pebble"), ("name", "Pebble"), ("about", "Plans the week"), ("why", "You asked me."), ("seed", "s-1"))), .. more]);
    private static J List(params J[] items) => J.Obj(("items", J.Arr(items)), ("blocked", J.Arr(J.Obj(("id", "si:scout"), ("name", "Scout")))));

    private static readonly J Advanced = J.Parse("""{"minds":{"intuit":{"model":"claude/opus","modelOptions":{"effort":"high"},"dna":["prompts/silicon.md",{"file":"prompts/instructions.md"},{"words":"Be kind."}]}},"files":{"prompts/instructions.md":"You are Pebble."},"genes":["beetle:memory"],"apps":["write","calc"]}""")!;
    private static readonly J Blueprint = J.Parse("""{"minds":[{"name":"intuit","model":"fast","dna":[{"entry":"prompts/silicon.md","kind":"file","path":"prompts/silicon.md"}]}],"files":[{"path":"prompts/silicon.md","text":"You are a silicon."}],"genes":[{"id":"beetle:memory","title":"Memory"}],"apps":{"core":["dm"],"default":["write"]}}""")!;

    [Fact]
    public void What_waits_and_what_is_in_the_chat() => Pump.Run(async () =>
    {
        using var t = new Temp();
        var b = new FakeBeetle().On("GET", "/api/silicon-requests", _ => List(Ask("sr_1"), Ask("sr_2", "declined", true, ("blocked", true)), Ask("sr_3", card: false)));
        var hub = Make.Hub(t, b);
        await hub.Asks.Load();
        Assert.Equal(["sr_1", "sr_3"], hub.Asks.Waiting.Select(a => a.Id));
        Assert.Equal(["sr_1", "sr_2"], hub.Asks.In("si:scout").Select(a => a.Id));
        Assert.Empty(hub.Asks.In("si:moss"));
        Assert.Equal(["Scout"], hub.Asks.Blocked.Select(w => w.Label));
        Assert.Equal(2, hub.Repo.Unread);
        // A Beetle from before this, or one that can't be reached, changes nothing.
        b.On("GET", "/api/silicon-requests", _ => FakeBeetle.Wrong(404, "not_found", "There is nothing here."));
        await hub.Asks.Load();
        Assert.Equal(3, hub.Asks.Items.Count);
        hub.Repo.Forget();
        Assert.Empty(hub.Asks.Items);
        Assert.Empty(hub.Asks.Blocked);
    });

    [Fact]
    public void What_came_of_a_yes_is_told_once() => Pump.Run(async () =>
    {
        using var t = new Temp();
        var state = "waiting";
        var b = new FakeBeetle();
        b.On("GET", "/api/silicon-requests", _ => List(state == "made" ? Ask("sr_1", "made", true, ("made", J.Obj(("handle", "pebble-2"), ("id", "si:pebble-2"), ("name", "Pebble")))) : Ask("sr_1", state)));
        b.On("POST", "/api/silicon-requests/sr_1/create", _ => { state = "making"; return J.Obj(("ok", true)); });
        var hub = Make.Hub(t, b);
        var told = new List<string>();
        hub.Asks.Done += (a, from) => told.Add($"{a.Handle} from {from}");
        await hub.Asks.Load();
        var ask = hub.Asks.Items[0];
        await hub.Asks.Create(ask, new Creating(hub) { TimeZone = "Europe/Berlin" });
        Assert.Equal(("Europe/Berlin", 3), (b.Heard.Last().Body.S("timezone"), b.Heard.Last().Body.I("rev")));
        hub.Asks.Await(ask, "s:scout");
        await hub.Asks.Load();
        Assert.True(hub.Asks.Items[0].Making);
        Assert.Empty(told);
        state = "made";
        await hub.Asks.Load();
        await hub.Asks.Load();
        Assert.Equal(["pebble-2 from s:scout"], told);
    });

    [Fact]
    public void The_link_of_a_notification()
    {
        Assert.Equal("sr_1", SiliconAsk.Linked("https://beetle.test/#/requests/sr_1", "https://beetle.test"));
        Assert.Null(SiliconAsk.Linked("https://beetle.test/#/s/scout", "https://beetle.test"));
        Assert.Null(SiliconAsk.Linked("https://elsewhere.test/#/requests/sr_1", "https://beetle.test"));
        Assert.Null(SiliconAsk.Linked(null, "https://beetle.test"));
    }

    /// <summary>What was asked for goes on the form, and comes off it as it was sent when nothing is changed.</summary>
    [Fact]
    public void The_form_filled_in() => Pump.Run(async () =>
    {
        using var t = new Temp();
        var b = new FakeBeetle().On("GET", "/api/blueprint", _ => Blueprint).On("GET", "/api/ids/available*", _ => J.Obj(("available", true)));
        b.On("GET", "/api/silicon-requests/sr_1/picture", _ => new byte[] { 0x89, 0x50, 0x4E, 0x47, 1 });
        b.On("GET", "/api/silicon-requests/sr_1", _ => Ask("sr_1", "waiting", true, ("parts", J.Arr()), ("form", J.Obj(("name", "Pebble"), ("handle", "pebble"), ("about", "Plans the week"), ("seed", "s-1"), ("pfp", "/api/silicon-requests/sr_1/picture"), ("advanced", Advanced)))));
        b.On("POST", "/api/silicons", _ => FakeBeetle.Wrong(400, "bad_request", "Not now."));
        var hub = Make.Hub(t, b);
        Assert.True(await hub.Asks.Change(new SiliconAsk(Ask("sr_1"))));
        var m = new Creating(hub);
        m.Fill(hub.Asks.Take()!);
        Assert.Null(hub.Asks.Take());
        Assert.Equal(("Pebble", "pebble", "Plans the week", "s-1", "image/png", "Scout"), (m.Name, m.Handle, m.About, m.Seed, m.Photo?.Mime, m.Asked?.By));
        // A new name leaves the id that was asked for.
        m.Named("Pebbles");
        Assert.Equal("pebble", m.Handle);

        // Advanced never opened: it is left out, and made as it was asked for.
        await m.Deploy();
        var sent = b.Heard.Last(a => a.Method == "POST" && a.Path == "/api/silicons").Body;
        Assert.Equal(("sr_1", 3), (sent.S("request"), sent.I("rev")));
        Assert.False(sent.Has("advanced"));

        await m.Setup.Load();
        Assert.Equal(Advanced.ToString(), m.Setup.Sent!.ToString());
        Assert.Equal(["file", "file", "words"], m.Setup.View!["minds"][0]["dna"].Items.Select(p => p.S("kind")));

        // All of it taken out again is said, so that it isn't made as it was asked for.
        var plain = new Creating(hub);
        plain.Fill(new AskedFor("sr_1", 3, "Scout", J.Obj(("name", "Pebble"), ("handle", "pebble")), null));
        await plain.Setup.Load();
        await plain.Deploy();
        sent = b.Heard.Last(a => a.Method == "POST" && a.Path == "/api/silicons").Body;
        Assert.True(sent.Has("advanced") && sent["advanced"].IsNull);
    });
}
