using Beetle.Core.Computer;

namespace Beetle.Core.Tests;

/// <summary>What a PC says of itself, in tests.</summary>
public sealed class TestFacts : IPcFacts
{
    public string Name => "TEST-PC";
    public string? Model => null;
    public string Os => "Windows 11";
    public J Can => J.Obj(Parts.Here.Append(Parts.Apps).Append("notify").Select(p => (p, (J?)true)).ToArray());
    public J Signals(bool apps) => J.Obj(("tz", "Asia/Kolkata"), ("battery", 0.8), ("charging", true));
    public Task<bool> Settle(string part) => Task.FromResult(true);
}

/// <summary>
/// Beetle's side of who may use a PC: read for one device it says which one is `this` and what is allowed there;
/// a change is answered with the whole account's view, which says neither.
/// </summary>
public class PcLinkTests
{
    private static readonly Who Scout = new("si:scout", "Scout", Uuid: "u-1");

    private sealed class Account
    {
        public readonly Dictionary<string, string> Access = [];
        public bool Off;
        public string Uuid = "u-1";
        public bool Joined;
        public FakeBeetle Beetle { get; } = new();

        public Account()
        {
            Beetle.On("PUT", "/api/phone/devices/*", _ => { Joined = true; return Seen(true); })
                .On("GET", "/api/phone/devices/*", _ => new FakeBeetle.Pipe())
                .On("GET", "/api/phone?device=*", _ => Seen(true))
                .On("GET", "/api/phone/inbox*", J.Obj(("seq", 0), ("items", J.Arr([]))))
                .On("PUT", "/api/phone/access/silicons/scout", a => { foreach (var (k, v) in a.Body.Fields) if (v.Text is "yes" or "no" or "ask") Access[k] = v.Text; return Seen(false); })
                .On("PUT", "/api/phone/access/devices/ref1", a => { Off = a.Body["on"].Flag == false; return Seen(false); });
        }

        public J Seen(bool mine) => J.Obj(
            ("devices", J.Arr(Joined ? [J.Obj(("id", "ref1"), ("name", "TEST-PC"), ("computer", true), ("this", mine), ("off", Off)), J.Obj(("id", "ref2"), ("name", "Other"), ("this", false))] : [])),
            ("silicons", J.Arr([J.Obj(("id", "si:scout"), ("handle", "scout"), ("name", "Scout"), ("uuid", Uuid), ("access", mine ? J.Obj(Access.Select(x => KeyValuePair.Create(x.Key, (J)x.Value!))) : J.Obj()))])),
            ("requests", J.Arr([])));
    }

    private static void With(Func<PcLink, Account, Temp, Task> what)
    {
        using var t = new Temp();
        Directory.CreateDirectory(t["work"]);
        var a = new Account();
        var hub = Make.Hub(t, a.Beetle);
        Pump.Run(async () =>
        {
            var link = new PcLink(hub, new TestFacts(), new TestPc(), new Folders(t.Dir, [t["beetle"]]), () => false, "1.0", 1);
            link.Start();
            await Until.True(() => link.Target == "ref1", "This PC never learned which one it is.");
            try { await what(link, a, t); } finally { link.Stop(); }
        });
    }

    /// <summary>The next read is asked now and answered, as things stand now, when the test says so.</summary>
    private static TaskCompletionSource Late(Account a)
    {
        var go = new TaskCompletionSource();
        var first = true;
        a.Beetle.On("GET", "/api/phone?device=*", _ => { var seen = a.Seen(true); if (!first) return seen; first = false; return Answer(); async Task<J> Answer() { await go.Task; return seen; } });
        return go;
    }

    [Fact]
    public void Allowing_one_part_leaves_the_others_and_this_PC_as_they_were() => With(async (link, a, t) =>
    {
        await link.Allow(Scout, Parts.Terminal, new Grant(Level.Ask, []));
        Assert.Equal("ref1", link.Target);
        await link.Allow(Scout, Parts.Files, new Grant(Level.Folders, [t["work"]]));
        Assert.Equal(Level.Ask, link.May.Chosen(Scout, Parts.Terminal)?.Level);
        Assert.Equal(Level.Folders, link.May.Chosen(Scout, Parts.Files)?.Level);
        await link.Take(Scout, Parts.Files);
        Assert.Equal(Level.Ask, link.May.Chosen(Scout, Parts.Terminal)?.Level);
        Assert.Null(link.May.Chosen(Scout, Parts.Files));
        Assert.Equal("ref1", link.Target);
        Assert.Equal(("yes", "ask"), (a.Access[Parts.Terminal], a.Access[Parts.Files]));
    });

    [Fact]
    public void An_answer_from_before_never_takes_back_what_was_just_allowed() => With(async (link, a, _) =>
    {
        var go = Late(a);
        var old = link.Reread();
        await Task.Delay(50);
        var allow = link.Allow(Scout, Parts.Terminal, new Grant(Level.Always, []));
        await Until.True(() => a.Access.GetValueOrDefault(Parts.Terminal) == "yes");
        go.SetResult();
        await allow;
        await old;
        Assert.Equal(Level.Always, link.May.Chosen(Scout, Parts.Terminal)?.Level);
        await link.Reread();
        Assert.Equal(Level.Always, link.May.Chosen(Scout, Parts.Terminal)?.Level);
    });

    [Fact]
    public void A_silicon_is_known_by_its_permanent_id_not_by_its_name() => With(async (link, a, _) =>
    {
        // Named without it, as an older note might, it is still the same one.
        await link.Allow(Scout with { Uuid = null }, Parts.Terminal, new Grant(Level.Always, []));
        Assert.Equal(Level.Always, link.May.Chosen(Scout, Parts.Terminal)?.Level);
        Assert.Equal("yes", a.Access[Parts.Terminal]);
        // Another silicon, made later under the same name, has nothing of it.
        a.Uuid = "u-2";
        await link.Reread();
        Assert.False(link.Allowed(Scout with { Uuid = "u-2" }, Parts.Terminal));
        await Until.True(() => a.Access[Parts.Terminal] == "ask", "Beetle still thinks the new one may.");
    });

    [Fact]
    public void Taken_back_elsewhere_it_ends_here_too() => With(async (link, a, _) =>
    {
        await link.Allow(Scout, Parts.Terminal, new Grant(Level.Always, []));
        a.Access[Parts.Terminal] = "no";
        await link.Reread();
        Assert.Null(link.May.Chosen(Scout, Parts.Terminal));
    });

    [Fact]
    public void Beetle_alone_can_allow_nothing_here() => With(async (link, a, _) =>
    {
        a.Access[Parts.Terminal] = "yes";
        await link.Reread();
        Assert.Null(link.May.Chosen(Scout, Parts.Terminal));
        await Until.True(() => a.Access[Parts.Terminal] == "ask", "Beetle was not told that it is not so.");
    });

    [Fact]
    public void The_one_switch_holds_against_an_answer_from_before() => With(async (link, a, _) =>
    {
        await link.SetOff(true);
        Assert.True(a.Off && link.May.Off);
        var go = Late(a);
        var old = link.Reread();
        await Task.Delay(50);
        var on = link.SetOff(false);
        await Until.True(() => !a.Off);
        go.SetResult();
        await on;
        await old;
        Assert.False(a.Off || link.May.Off);
        a.Off = true;                             // on the web
        await link.Reread();
        Assert.True(link.May.Off);
    });

    /// <summary>Turning everything off needs nobody's leave, and no connection.</summary>
    [Fact]
    public void Everything_is_off_at_once_also_while_Beetle_is_out_of_reach() => With(async (link, a, t) =>
    {
        await link.Allow(Scout, Parts.Terminal, new Grant(Level.Always, []));
        await link.Allow(Scout, Parts.Files, new Grant(Level.Always, []));
        a.Beetle.On("POST", "/api/phone/devices/*", J.Obj(("go", true), ("state", "running"), ("have", 0), ("input", 0)));
        link.Runner.On(J.Obj(("type", "job"), ("id", "long"), ("kind", "run"), ("args", J.Obj(("command", OperatingSystem.IsWindows() ? "ping -n 60 127.0.0.1 >nul" : "sleep 60"))), ("silicon", Scout.Json), ("have", 0)));
        await Until.True(() => link.Runner.Running.Count == 1);
        a.Beetle.Offline = true;
        await link.TakeAll();
        Assert.Empty(link.May.All());
        await Until.True(() => link.Runner.Running.Count == 0);
        // Beetle hears of it when this PC next asks how it stands.
        Assert.Equal("yes", a.Access[Parts.Terminal]);
        a.Beetle.Offline = false;
        await link.Reread();
        await Until.True(() => a.Access[Parts.Terminal] == "ask" && a.Access[Parts.Files] == "ask");
        Assert.Empty(link.May.All());
    });

    [Fact]
    public void Every_change_says_that_this_PC_asks_for_it() => With(async (link, a, t) =>
    {
        a.Beetle.On("POST", "/api/phone/requests/*", _ => a.Seen(false));
        await link.Allow(Scout, Parts.Terminal, new Grant(Level.Ask, []));
        await link.Allow(Scout, "notify");
        await link.Take(Scout, Parts.Terminal);
        await link.SetOff(true);
        await link.Answer(J.Obj(("id", "q1"), ("silicon", Scout.Json), ("caps", J.Texts([Parts.Files]))), "never");
        var asked = a.Beetle.Heard.Where(h => h.Method is "PUT" or "POST" && (h.Path.StartsWith("/api/phone/access/") || h.Path.StartsWith("/api/phone/requests/"))).ToList();
        Assert.Equal(5, asked.Count);
        Assert.All(asked, h => { Assert.Equal(link.Device, h.Body.S("from")); Assert.True(h.Body["device"].IsNull, h.Path); });
    });

    [Fact]
    public void What_was_answered_elsewhere_is_taken_away_here() => With(async (link, a, t) =>
    {
        List<J> box = [];
        J One(string id, int seq, string kind, params (string, J?)[] more) => J.Obj([("id", id), ("seq", seq), ("kind", kind), ("title", id), .. more]);
        a.Beetle.On("GET", "/api/phone/inbox*", q =>
        {
            Assert.Contains($"device={link.Device}", q.Path);
            var after = int.Parse(System.Text.RegularExpressions.Regex.Match(q.Path, "after=(-?[0-9]+)").Groups[1].Value);
            return J.Obj(("seq", box.Count == 0 ? 100 : 106), ("items", J.Arr(box.Where(i => i.I("seq") > after))));
        });
        List<string> came = [], over = [];
        link.Arrived += i => came.Add(i.S("id"));
        link.Over += over.Add;
        await link.Reread();                       // from here on it is news
        box.AddRange([One("ask", 102, "ask"), One("done", 103, "ask", ("answered", J.Obj(("choice", "Yes")))), One("theirs", 104, "ask", ("target", "ref2")), One("note", 105, "notify", ("target", "ref1")), One("mine", 106, "ask")]);
        await link.Reread();
        Assert.Equal(["ask", "note", "mine"], came);
        Assert.Empty(over);
        await link.AnswerAsk("mine", "Yes");       // answered here: its notification goes by the press itself
        box[0] = box[0].With("answered", J.Obj(("choice", "No")));
        await link.Reread();
        Assert.Equal(["ask"], over);
        box.RemoveAll(i => i.S("id") == "note");
        await link.Reread();
        Assert.Equal(["ask", "note"], over);
        await link.Reread();
        Assert.Equal((3, 2), (came.Count, over.Count));
    });
}
