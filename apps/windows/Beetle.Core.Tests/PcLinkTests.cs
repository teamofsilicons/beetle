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
        /// <summary>What a Beetle that knows the choices has; null for one from before them.</summary>
        public Dictionary<string, string?>? Choices;
        public List<J> Told { get; } = [];
        public bool Refuses;
        public FakeBeetle Beetle { get; } = new();

        public Account()
        {
            Beetle.On("PUT", "/api/phone/devices/*", _ => { Joined = true; return Seen(true); })
                .On("GET", "/api/phone/devices/*", _ => new FakeBeetle.Pipe())
                .On("GET", "/api/phone?device=*", _ => Seen(true))
                .On("GET", "/api/phone/inbox*", J.Obj(("seq", 0), ("items", J.Arr([]))))
                .On("PUT", "/api/phone/access/silicons/scout", a =>
                {
                    if (Refuses) return FakeBeetle.Wrong(403, "only_on_computer", "Not from here.");
                    Told.Add(a.Body);
                    if (Choices is { } c)
                    {
                        // As its server keeps them: the old words, and the choices beside them.
                        foreach (var (k, v) in a.Body.Fields) if (v.Text is "yes" or "no" or "ask" && k != "from") c[k] = v.Text switch { "yes" => a.Body["levels"][k].So("level") ?? "always", "no" => "deny", _ => null };
                        foreach (var (k, v) in a.Body["choices"].Fields) c[k] = v.Text;
                    }
                    foreach (var (k, v) in a.Body.Fields) if (v.Text is "yes" or "no" or "ask") Access[k] = v.Text;
                    return Seen(false);
                })
                .On("PUT", "/api/phone/access/devices/ref1", a => { Off = a.Body["on"].Flag == false; return Seen(false); });
        }

        public J Seen(bool mine) => J.Obj(
            ("devices", J.Arr(Joined ? [J.Obj(("id", "ref1"), ("name", "TEST-PC"), ("computer", true), ("this", mine), ("off", Off)), J.Obj(("id", "ref2"), ("name", "Other"), ("this", false))] : [])),
            ("silicons", J.Arr([J.Obj(("id", "si:scout"), ("handle", "scout"), ("name", "Scout"), ("uuid", Uuid), ("access", mine ? J.Obj(Access.Select(x => KeyValuePair.Create(x.Key, (J)x.Value!))) : J.Obj()), ("choices", mine && Choices is { } c ? J.Obj(c.Select(x => KeyValuePair.Create(x.Key, (J?)x.Value ?? J.Null))) : null))])),
            ("requests", J.Arr([])));
    }

    private static readonly string[] All = [.. Parts.Here, Parts.Apps, "notify", "triggers", "wifi", "widgets"];

    /// <summary>With a Beetle that knows the four choices. Nothing is chosen but what is open to everybody's own silicons.</summary>
    private static void WithChoices(Func<PcLink, Account, Temp, Task> what) => With(what, All.ToDictionary(p => p, p => p is "triggers" or "wifi" or "widgets" ? "always" : (string?)null));

    private static void With(Func<PcLink, Account, Temp, Task> what, Dictionary<string, string?>? choices = null)
    {
        using var t = new Temp();
        Directory.CreateDirectory(t["work"]);
        var a = new Account { Choices = choices };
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
    public void One_PC_is_the_same_after_installing_anew_and_another_account_cant_be_told_to_be_on_it()
    {
        var one = PcLink.Machine("u-ana", "guid|sid");
        Assert.Equal(one, PcLink.Machine("u-ana", "guid|sid"));
        Assert.Matches("^[0-9a-f]{64}$", one);
        Assert.Equal(4, new[] { one, PcLink.Machine("u-work", "guid|sid"), PcLink.Machine("u-ana", "guid|other"), PcLink.Machine("u-ana", "other|sid") }.Distinct().Count());
        Assert.All(new[] { PcLink.Machine(null, "guid|sid"), PcLink.Machine("u-ana", null) }, Assert.Null);
    }

    /// <summary>Where it can't be said, or isn't to be, the field isn't there.</summary>
    [Fact]
    public void A_PC_that_cant_be_named_says_nothing() => With((link, _, _) => { Assert.True(link.Registration()["machine"].IsNull); return Task.CompletedTask; });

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
        await link.Answer(J.Obj(("id", "q1"), ("silicon", Scout.Json), ("caps", J.Texts([Parts.Files]))), "deny");
        var asked = a.Beetle.Heard.Where(h => h.Method is "PUT" or "POST" && (h.Path.StartsWith("/api/phone/access/") || h.Path.StartsWith("/api/phone/requests/"))).ToList();
        Assert.Equal(5, asked.Count);
        Assert.All(asked, h => { Assert.Equal(link.Device, h.Body.S("from")); Assert.True(h.Body["device"].IsNull, h.Path); });
    });

    [Fact]
    public void This_PC_says_that_it_knows_the_choices() => With((link, a, _) =>
    {
        Assert.True(a.Beetle.Heard.First(h => h.Method == "PUT" && h.Path.StartsWith("/api/phone/devices/")).Body["can"].B("choices"));
        return Task.CompletedTask;
    });

    [Fact]
    public void Each_choice_is_kept_here_and_told_to_Beetle() => WithChoices(async (link, a, t) =>
    {
        foreach (var p in Parts.Here.Append(Parts.Apps)) Assert.Null(link.ChoiceOf(Scout, p));
        Assert.Equal(("always", null), (link.ChoiceOf(Scout, "wifi"), link.ChoiceOf(Scout, "notify")));
        await link.Allow(Scout, Parts.Terminal, new Grant(Level.Always, []));
        await link.Allow(Scout, Parts.Screen, new Grant(Level.Ask, []));
        await link.Allow(Scout, Parts.Files, new Grant(Level.Folders, [t["work"]]));
        await link.Deny(Scout, Parts.Control);
        await link.Allow(Scout, Parts.Apps, new Grant(Level.Ask, []));
        await link.Deny(Scout, "wifi");
        (string, string)[] want = [(Parts.Terminal, "always"), (Parts.Screen, "ask"), (Parts.Files, "folders"), (Parts.Control, "deny"), (Parts.Apps, "ask"), ("wifi", "deny")];
        await link.Reread();
        foreach (var (p, c) in want) Assert.Equal((c, c), (link.ChoiceOf(Scout, p), a.Choices![p]));
        Assert.True(link.May.Denied(Scout, Parts.Control));
        Assert.Equal(6, a.Told.Count);
        Assert.All(a.Told, b => Assert.Equal(link.Device, b.S("from")));
        Assert.All(a.Told.Where(b => b.Has("choices")), b => Assert.Equal("ref1", b.S("target")));
        // Folders still go the way they always went.
        Assert.Equal(t["work"], a.Told[2]["levels"][Parts.Files].Strings("folders").Single());
        Assert.Equal((true, false), (link.CanAsk(Scout, Parts.Apps), link.CanAsk(Scout, "notify")));
        await link.Take(Scout, Parts.Control);
        Assert.Null(link.ChoiceOf(Scout, Parts.Control));
    });

    [Fact]
    public void Beetle_takes_away_only_what_it_calls_denied_or_not_chosen() => WithChoices(async (link, a, _) =>
    {
        foreach (var p in new[] { Parts.Terminal, Parts.Files, Parts.Screen, Parts.Clipboard, Parts.Control }) await link.Allow(Scout, p, new Grant(Level.Always, []));
        await link.Deny(Scout, Parts.Automation);
        a.Told.Clear();
        a.Choices![Parts.Terminal] = "deny";       // on the web
        a.Choices[Parts.Files] = null;
        a.Choices[Parts.Clipboard] = "ask";
        a.Choices.Remove(Parts.Control);           // it says nothing of it
        a.Access.Clear();                          // the old words count no more
        await link.Reread();
        Assert.Equal(("deny", null), (link.ChoiceOf(Scout, Parts.Terminal), link.ChoiceOf(Scout, Parts.Files)));
        Assert.Null(link.May.Chosen(Scout, Parts.Terminal));
        foreach (var p in new[] { Parts.Screen, Parts.Clipboard, Parts.Control }) Assert.Equal("always", link.ChoiceOf(Scout, p));
        Assert.Empty(a.Told);
        // Denied elsewhere, it is given up elsewhere as well: then it asks here again.
        a.Choices[Parts.Terminal] = null;
        await link.Reread();
        Assert.Null(link.ChoiceOf(Scout, Parts.Terminal));
    });

    [Fact]
    public void Beetle_gives_nothing_not_even_a_question_for_what_was_denied_here() => WithChoices(async (link, a, _) =>
    {
        await link.Deny(Scout, Parts.Terminal);
        foreach (var said in new[] { "always", null })
        {
            a.Choices![Parts.Terminal] = said;
            a.Choices[Parts.Files] = "always";
            await link.Reread();
            Assert.True(link.May.Denied(Scout, Parts.Terminal));
            Assert.Null(link.ChoiceOf(Scout, Parts.Files));
            await Until.True(() => a.Choices[Parts.Terminal] == "deny" && a.Choices[Parts.Files] is null, "Beetle was not told how it is here.");
        }
    });

    [Fact]
    public void Denied_while_Beetle_is_out_of_reach_it_is_denied_here_and_there_later() => WithChoices(async (link, a, _) =>
    {
        await link.Allow(Scout, Parts.Terminal, new Grant(Level.Always, []));
        a.Beetle.Offline = true;
        await Assert.ThrowsAsync<ApiError>(() => link.Deny(Scout, Parts.Terminal));
        Assert.Equal("deny", link.ChoiceOf(Scout, Parts.Terminal));
        a.Beetle.Offline = false;
        await link.Reread();
        await Until.True(() => a.Choices![Parts.Terminal] == "deny");
        // A yes that Beetle does not take leaves the no that was there.
        a.Refuses = true;
        await Assert.ThrowsAsync<ApiError>(() => link.Allow(Scout, Parts.Terminal, new Grant(Level.Always, [])));
        Assert.True(link.May.Denied(Scout, Parts.Terminal));
    });

    [Fact]
    public void With_a_Beetle_from_before_the_choices_it_is_as_it_was() => With(async (link, a, _) =>
    {
        await link.Allow(Scout, Parts.Terminal, new Grant(Level.Ask, []));
        await link.Deny(Scout, Parts.Files);
        await link.Allow(Scout, Parts.Apps);
        Assert.Equal(("yes", "no", "yes"), (a.Access[Parts.Terminal], a.Access[Parts.Files], a.Access[Parts.Apps]));
        Assert.All(a.Told, b => Assert.False(b.Has("choices")));
        Assert.Equal("ask", a.Told[0]["levels"][Parts.Terminal].S("level"));
        Assert.False(link.CanAsk(Scout, Parts.Apps));
        Assert.True(link.CanAsk(Scout, Parts.Screen));
        // It could only open it, so it stays closed.
        await link.Allow(Scout, Parts.Apps, new Grant(Level.Ask, []));
        Assert.Equal("ask", a.Access[Parts.Apps]);
    });

    private static void Send(PcLink link, params string[] ids)
    {
        foreach (var id in ids) link.Runner.On(J.Obj(("type", "job"), ("id", id), ("kind", "run"), ("args", J.Obj(("command", "echo ok"))), ("silicon", Scout.Json), ("needs", "ask"), ("choice", J.Null), ("have", 0)));
    }

    /// <summary>The three buttons of the first time, and the third answer of "Ask each time".</summary>
    [Theory]
    [InlineData("always", "always", 2)]
    [InlineData("ask", "ask", 1)]
    [InlineData("deny", "deny", 0)]
    [InlineData("once", null, 1)]
    [InlineData("no", null, 0)]
    public void The_first_question_brings_up_the_choice(string answer, string? choice, int ran) => WithChoices(async (link, a, _) =>
    {
        a.Beetle.On("POST", "/api/phone/devices/*", J.Obj(("go", true), ("state", "running"), ("have", 0), ("input", 0)));
        Send(link, "one", "two");
        await Until.True(() => link.Runner.Waiting.Count == 2);
        await link.Answer(link.Runner.Find("one")!, answer);
        Assert.Equal((choice, choice), (link.ChoiceOf(Scout, Parts.Terminal), a.Choices![Parts.Terminal]));
        await Until.True(() => link.Runner.Items.Count(i => i.Stage == Stage.Done) == ran);
        // The other one goes ahead, ends, or waits for its own answer.
        Assert.Equal(answer is "always" or "deny" ? 0 : 1, link.Runner.Waiting.Count);
        Send(link, "three");
        await Until.True(() => link.Runner.Find("three") is { } i && (i.Over || i.Stage == Stage.Asking));
        Assert.Equal(answer == "deny" ? Stage.Refused : Stage.Asking, link.Runner.Find("three")!.Stage);
    });

    [Fact]
    public void A_yes_goes_ahead_also_when_the_choice_is_not_taken() => WithChoices(async (link, a, _) =>
    {
        a.Beetle.On("POST", "/api/phone/devices/*", J.Obj(("go", true), ("state", "running"), ("have", 0), ("input", 0)));
        Send(link, "one");
        await Until.True(() => link.Runner.Waiting.Count == 1);
        a.Refuses = true;
        await Assert.ThrowsAsync<ApiError>(() => link.Answer(link.Runner.Waiting[0], "always"));
        await Until.True(() => link.Runner.Find("one")!.Stage == Stage.Done);
        Assert.Null(link.ChoiceOf(Scout, Parts.Terminal));
    });

    [Fact]
    public void What_runs_by_a_first_yes_ends_when_that_is_taken_back() => WithChoices(async (link, a, _) =>
    {
        a.Beetle.On("POST", "/api/phone/devices/*", J.Obj(("go", true), ("state", "running"), ("have", 0), ("input", 0)));
        link.Runner.On(J.Obj(("type", "job"), ("id", "long"), ("kind", "run"), ("args", J.Obj(("command", OperatingSystem.IsWindows() ? "ping -n 60 127.0.0.1 >nul" : "sleep 60"))), ("silicon", Scout.Json), ("have", 0)));
        await Until.True(() => link.Runner.Waiting.Count == 1);
        await link.Answer(link.Runner.Waiting[0], "always");
        await Until.True(() => link.Runner.Running.Count == 1);
        a.Choices![Parts.Terminal] = null;         // on the web
        await link.Reread();
        await Until.True(() => link.Runner.Find("long")!.Stage == Stage.Stopped);
    });

    [Theory]
    [InlineData("always", "always", "allow")]
    [InlineData("ask", "each", "allow")]
    [InlineData("deny", "deny", "never")]
    [InlineData("later", "later", "later")]
    public void A_request_is_answered_with_a_choice(string answer, string said, string before)
    {
        foreach (var older in new[] { false, true })
        {
            async Task Try(PcLink link, Account a, Temp _)
            {
                J heard = J.Null;
                // Its server keeps what was answered, before anybody reads it again.
                a.Beetle.On("POST", "/api/phone/requests/q1", q =>
                {
                    heard = q.Body;
                    if (a.Choices is not null) a.Choices[Parts.Screen] = answer == "later" ? null : answer;
                    else a.Access[Parts.Screen] = answer switch { "later" => "ask", "deny" => "no", _ => "yes" };
                    return a.Seen(false);
                });
                await link.Answer(J.Obj(("id", "q1"), ("silicon", Scout.Json), ("caps", J.Texts([Parts.Screen]))), answer);
                Assert.Equal((older ? before : said, link.Device), (heard.S("answer"), heard.S("from")));
                if (older && before == "allow") Assert.Equal(answer, heard["levels"][Parts.Screen].S("level"));
                Assert.Equal(answer == "later" ? null : answer, link.ChoiceOf(Scout, Parts.Screen));
            }
            if (older) With(Try); else WithChoices(Try);
        }
    }

    [Fact]
    public void A_part_that_Beetle_keeps_is_asked_about_here_and_only_such_a_part() => WithChoices(async (link, a, _) =>
    {
        List<J> box = [];
        a.Beetle.On("GET", "/api/phone/inbox*", q => J.Obj(("seq", 200), ("items", J.Arr(box.Where(i => i.I("seq") > int.Parse(System.Text.RegularExpressions.Regex.Match(q.Path, "after=(-?[0-9]+)").Groups[1].Value))))));
        await link.Reread();
        J Permit(string id, int seq, string part, string? to = "ref1") => J.Obj(("id", id), ("seq", seq), ("kind", "permit"), ("part", part), ("target", to), ("silicon", Scout.Json), ("handle", "scout"), ("title", "Scout would like to see your apps"));
        box.AddRange([Permit("p1", 201, Parts.Apps), Permit("p2", 202, Parts.Terminal), Permit("p3", 203, Parts.Apps, "ref2"), Permit("p4", 204, Parts.Apps, null)]);
        a.Beetle.On("POST", "/api/phone/permits/p1", q => { Assert.Equal(("each", link.Device), (q.Body.S("answer"), q.Body.S("from"))); a.Choices![Parts.Apps] = "ask"; box.Clear(); return J.Obj(("ok", true)); });
        await link.Reread();
        Assert.Equal("p1", Assert.Single(link.Permits).S("id"));
        await link.Answer(link.Permits[0], Scout, "ask");
        Assert.Empty(link.Permits);
        Assert.Equal("ask", link.ChoiceOf(Scout, Parts.Apps));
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
