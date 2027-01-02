using System.Runtime.CompilerServices;

namespace Beetle.Core.Tests;

/// <summary>Whether it may be counted how somebody uses Beetle, and what goes out then (docs/analytics.md).</summary>
public class MeasureTests
{
    private static J How(string? card, bool counting, bool on = false, string? settled = null) => J.Obj(("card", card), ("counting", counting), ("on", on), ("settled", settled), ("words", 1), ("text", J.Obj(
        ("card", card is null ? J.Null : J.Obj(("title", "Help us?"), ("text", "With your OK."), ("yes", "Yes"), ("no", "No thanks"), ("more", J.Obj(("text", "What we’d see"), ("link", "/privacy#counting"))), ("spoken", J.Obj(("yes", "Yes, share"), ("no", "No, don’t"))), ("said", J.Obj(("yes", "Thank you."), ("no", "It stays off."))))),
        ("settings", J.Obj(("title", "Share how I use Beetle"))))));

    private sealed class One : IDisposable
    {
        public readonly Town T;
        public readonly Hub Hub;
        public DateTimeOffset Now = new(2027, 1, 2, 10, 0, 0, TimeSpan.Zero);
        public J Says = How("ask", false);
        public bool Away;
        public Measure M { get; }
        public IEnumerable<J> Sent => T.Of("/api/measure").Where(x => x.Method == "POST").Select(x => x.Body);
        public One(Town t, Hub h)
        {
            (T, Hub, M) = (t, h, new Measure(h, () => Now));
            t.B.On("GET", "/api/measure*", _ => Away ? FakeBeetle.Wrong(503, "busy", "Not now.") : Says)
                .On("PUT", "/api/measure", a => Away ? FakeBeetle.Wrong(503, "busy", "Not now.") : Says = a.Body.Has("shown") ? Says.With("counting", true) : How(null, a.Body.S("answer") == "yes", a.Body.S("answer") == "yes"))
                .On("POST", "/api/measure", _ => Away ? FakeBeetle.Wrong(503, "busy", "Not now.") : J.Obj(("ok", true), ("counting", Says.B("counting"))));
        }
        public void Dispose() => Measure.Zone = "";
    }
    private static void With(Func<One, Task> what) => Town.With(async t => { using var o = new One(t, (await Town.In(t.Open(), "c:ana")).Hub); Measure.Zone = "Europe/Berlin"; await what(o); });

    [Fact]
    public void Nothing_is_kept_or_sent_before_a_yes() => With(async o =>
    {
        o.M.Screen("chats");
        o.M.Begin();
        o.M.Control("list.new");
        await Until.True(() => o.M.Card == "ask");
        Assert.EndsWith("zone=Europe%2FBerlin", o.T.Of("/api/measure").First().Path);
        o.M.Screen("chat");
        o.M.Control("composer.send");
        for (var i = 0; i < 2 * Measure.Every; i++) o.M.Tick(true);
        Assert.Empty(o.Sent);
        // It was looked at, and that alone is no yes.
        Assert.DoesNotContain(o.T.Of("/api/measure"), x => x.Method == "PUT");
        Assert.Equal("Thank you.", await o.M.Answer(true));
        var put = o.T.Of("/api/measure").Single(x => x.Method == "PUT").Body;
        Assert.Equal(("yes", 1, "Europe/Berlin"), (put.S("answer"), put.Io("words"), put.S("zone")));
        Assert.Equal((null, true, true), (o.M.Card, o.M.Counting, o.M.On));
        // From now on: where they are, and nothing of before.
        o.M.Control("message.copy");
        await o.M.Send();
        var sent = o.Sent.Single();
        Assert.Equal("[{\"screen\":\"chat\"},{\"control\":\"message.copy\"}]", sent["did"].ToString());
        Assert.Equal(("windows", "computer", "Europe/Berlin"), (sent["about"].S("system"), sent["about"].S("device"), sent["about"].S("zone")));
        // And a no ends it at once.
        o.M.Control("message.copy");
        await o.M.Answer(false);
        o.M.Control("message.copy");
        await o.M.Send();
        Assert.Single(o.Sent);
    });

    /// <summary>The card that tells counts as shown after four seconds before their eyes, and not by being there.</summary>
    [Fact]
    public void A_card_that_tells_has_to_have_been_seen() => With(async o =>
    {
        o.Says = How("tell", false);
        o.M.Begin();
        await Until.True(() => o.M.Card == "tell");
        for (var i = 0; i < 20; i++) o.M.Tick(false);
        for (var i = 0; i < 3; i++) o.M.Tick(true);
        Assert.False(o.M.Counting);
        Assert.DoesNotContain(o.T.Of("/api/measure"), x => x.Method == "PUT");
        o.M.Tick(true);
        await Until.True(() => o.M.Counting);
        // It stays until they press one.
        Assert.Equal(("tell", 1), (o.M.Card, o.T.Of("/api/measure").Single(x => x.Method == "PUT").Body.Io("shown")));
    });

    [Fact]
    public void What_cant_be_sent_goes_along_once_more_and_is_then_thrown_away() => With(async o =>
    {
        o.Says = How(null, true, true);
        o.M.Control("list.new");
        o.M.Begin();
        o.M.Control("list.pin");
        await Until.True(() => o.M.Counting);
        o.Away = true;
        await o.M.Send();
        o.M.Control("list.mute");
        await o.M.Send();
        o.Away = false;
        await o.M.Send();
        Assert.Equal(["list.pin", "list.pin,list.mute", "list.mute"], o.Sent.Select(s => string.Join(',', s["did"].Items.Select(r => r.S("control")))));
        // Told that it may not any more: nothing is collected from there on, and it is asked how it stands.
        o.Says = How(null, false);
        o.M.Control("list.hide");
        await o.M.Send();
        Assert.False(o.M.Counting);
    });

    [Fact]
    public void Nothing_of_one_account_is_counted_as_anothers() => With(async o =>
    {
        o.Says = How(null, true, true);
        o.M.Begin();
        await Until.True(() => o.M.Counting);
        o.M.Screen("chat");
        var done = o.M.Clock("open_chat");
        await o.M.Leave();
        var first = o.Sent.Single();
        // For as long as another one is in use nothing of this one is.
        o.M.Control("list.new");
        done();
        o.M.Begin();
        await Until.True(() => o.M.Counting);
        o.M.Screen("chat");
        await o.M.Send();
        Assert.Equal("[{\"screen\":\"chat\"}]", o.Sent.Last()["did"].ToString());
        Assert.NotEqual(first.S("session"), o.Sent.Last().S("session"));
        // Half an hour away is another session too.
        o.M.Back();
        o.Now += TimeSpan.FromMinutes(31);
        o.M.Front();
        o.M.Screen("home");
        await o.M.Send();
        Assert.Equal(3, o.Sent.Select(s => s.S("session")).Distinct().Count());
    });

    [Fact]
    public void A_card_comes_when_its_time_has_come_and_nobody_waits_for_beetle() => With(async o =>
    {
        o.Away = true;
        o.M.Begin();
        await Until.True(() => o.T.Of("/api/measure").Any());
        Assert.Null(o.M.State);
        o.Away = false;
        o.Says = How(null, false);
        o.M.Front();
        Assert.Single(o.T.Of("/api/measure"));
        o.Now += TimeSpan.FromMinutes(2);
        o.M.Front();
        await Until.True(() => o.M.State is not null);
        // A silicon answered them for the first time meanwhile.
        o.Says = How("ask", false);
        o.Now += TimeSpan.FromMinutes(2);
        o.M.Front();
        await Until.True(() => o.M.Card == "ask");
        o.Away = true;
        await Assert.ThrowsAsync<ApiError>(() => o.M.Answer(false));
        Assert.Equal("ask", o.M.Card);
    });

    [Theory]
    [InlineData("not_here", false), InlineData("age", false), InlineData("organization", true), InlineData(null, true)]
    public void Settings_has_rows_of_it_only_where_something_is_counted(string? settled, bool rows) => With(async o =>
    {
        o.Says = How(null, false, false, settled);
        o.M.Begin();
        await Until.True(() => o.M.State is not null);
        Assert.Equal(rows, o.M.Rows);
    });

    [Fact]
    public void A_beetle_that_didnt_end_well_left_its_mark()
    {
        using var t = new Temp();
        var file = Path.Combine(t["x"], "open");
        Directory.CreateDirectory(t["x"]);
        OpenMark Next() { var m = new OpenMark(file); m.Starts(); return m; }
        Assert.Null(Next().Left);
        Assert.Equal("start", Next().Left);
        Next().Runs();
        var last = Next();
        Assert.Equal("running", last.Left);
        last.Ends();
        Assert.Null(Next().Left);
    }

    private static string Here([CallerFilePath] string at = "") => at;

    /// <summary>Every name this app counts by is on Beetle's list: the server takes no other.</summary>
    [Fact]
    public void The_names_are_those_of_the_list()
    {
        var root = Path.GetFullPath(Path.Combine(Path.GetDirectoryName(Here())!, "..", "..", ".."));
        var all = J.Parse(File.ReadAllBytes(Path.Combine(root, "server", "measure-names.json")))!;
        bool On(string list, string name) => all[list].Has(name);
        Assert.All(Counted.Screens, n => Assert.True(On("screens", n), n));
        Assert.All(Counted.Controls, n => Assert.True(On("controls", n), n));
        // And those that stand on a control, or in what happens, in the code itself.
        var code = string.Join('\n', Directory.EnumerateFiles(Path.Combine(root, "apps", "windows"), "*.cs", SearchOption.AllDirectories).Where(f => !f.Contains("Tests") && !f.Contains($"{Path.DirectorySeparatorChar}obj{Path.DirectorySeparatorChar}")).Select(File.ReadAllText));
        var on = System.Text.RegularExpressions.Regex.Matches(code, @"(?:\.Counts|Measure\.Control|\bM\.Control)\(""([^""]+)""\)").Select(m => m.Groups[1].Value).ToList();
        Assert.True(on.Count > 15, $"{on.Count}");
        Assert.All(on, n => Assert.True(On("controls", n), n));
        Assert.All(System.Text.RegularExpressions.Regex.Matches(code, @"(?:Time|Clock)\(""([^""]+)""").Select(m => m.Groups[1].Value), n => Assert.True(On("times", n), n));
        Assert.All(new[] { "message", "call", "permission", "silicon", "other" }, n => Assert.True(On("notifications", n), n));
        var every = Counted.In(Outgoing.New("Hi", [new Attachment { Kind = "image" }, new Attachment { Kind = "file" }, new Attachment { Kind = "audio", Voice = true }])).ToList();
        Assert.Equal(["text", "photo", "file", "voice_note"], every);
        Assert.All(every.Concat(["gif", "sticker"]), n => Assert.True(On("features", n), n));
    }

    [Theory]
    [InlineData("settings/silicons/pebble/prompts", "silicon_dna"), InlineData("settings/silicons/pebble", "silicon_general"), InlineData("settings/silicons", "settings_silicons"), InlineData("settings/org-members/u-1", "org_person"),
     InlineData("settings/devices/x", "device"), InlineData("new/scout", "new_silicon"), InlineData("org/join/tok", "join"), InlineData("invite/tok", "invite"), InlineData("blocked", null), InlineData("settings/org-guests", null)]
    public void A_place_has_its_name_and_never_what_is_open_in_it(string place, string? name) => Assert.Equal(name, Counted.Screen(place));
}

/// <summary>Only with Beetle's own answers about counting on this machine: <c>node test/standins/measure.js</c>, its address in BEETLE_MEASURE.</summary>
public sealed class MeasureFact : FactAttribute
{
    public static string At => Environment.GetEnvironmentVariable("BEETLE_MEASURE") ?? "";
    public MeasureFact() { if (At.Length == 0) Skip = "BEETLE_MEASURE is not set."; }
}

public class MeasureLiveTests
{
    private static readonly HttpClient Web = new();
    private static async Task<J> Dev(string path, J? body = null)
    {
        using var r = body is null ? await Web.GetAsync(MeasureFact.At + path) : await Web.PostAsync(MeasureFact.At + path, new ByteArrayContent(body.Utf8()));
        return J.Parse(await r.Content.ReadAsByteArrayAsync()) ?? J.Null;
    }

    [MeasureFact]
    public void Everything_this_app_tells_is_taken() => Pump.Run(async () =>
    {
        using var t = new Temp();
        var places = new Places(t["beetle"]);
        new SignIns(places, new PlainSeal()).Put(new SignIn(MeasureFact.At, "standin", "c:standin"), true);
        using var all = new Accounts(places, new PlainSeal(), MeasureFact.At);
        var m = all.Now.Measure;
        Measure.Zone = "Europe/Berlin";
        m.Device = () => ("11", 1100, "wifi");
        async Task As(string who) { await Dev("/standin/as", J.Obj(("as", who))); await m.Leave(); m.Begin(); await Until.True(() => m.State is not null); }

        await As("ask");
        Assert.Equal(("ask", false, true), (m.Card, m.Counting, m.Rows));
        Assert.All(new[] { m.Words!.Title, m.Words.Text, m.Words.Yes, m.Words.No, m.Words.More, m.Words.Link, m.Words.SpokenYes, m.Words.SpokenNo, m.Words.SaidYes, m.Words.SaidNo, m.Row.S("title"), m.Row.S("about"), m.Row["copy"].S("title"), m.Row["remove"].S("ask"), m.Row["remove"].S("done") }, w => Assert.NotEmpty(w));
        Assert.Equal(m.Words!.SaidYes, await m.Answer(true));
        foreach (var s in Counted.Screens) m.Screen(s);
        foreach (var c in Counted.Controls) m.Control(c);
        await m.Send();
        foreach (var f in new[] { "text", "voice_note", "file", "photo", "gif", "sticker" }) m.Feature(f);
        m.Time("start", TimeSpan.FromSeconds(1.5));
        m.Time("open_chat", TimeSpan.FromSeconds(0.2));
        foreach (var n in new[] { "message", "call", "permission", "silicon", "other" }) { m.Notification(n, false); m.Notification(n, true); }
        m.Call(true, TimeSpan.FromMinutes(1), "left", 2);
        m.Broke("crash", "running");
        m.Broke("error", "running");
        await m.Send();
        var asked = (await Dev("/standin"))["asked"];
        Assert.Equal(2, asked.Items.Count(a => a.S("method") == "POST"));
        Assert.Equal("", string.Join('\n', asked.Items.SelectMany(a => a["answer"].Strings("refused"))));
        Assert.DoesNotContain(asked.Items, a => a.B("noZone"));
        Assert.NotEmpty(await m.Copy());
        await m.Remove();
        Assert.True(m.On);
        await m.Answer(false);
        Assert.Equal((false, false), (m.On, m.Counting));

        await As("tell");
        for (var i = 0; i < Measure.Looked; i++) m.Tick(true);
        await Until.True(() => m.Counting);
        Assert.Equal("tell", m.Card);
        await As("organization");
        Assert.Equal(("organization", true, null), (m.Settled, m.Rows, m.Card));
        foreach (var none in new[] { "off", "young" }) { await As(none); Assert.Equal((false, null, false), (m.Rows, m.Card, m.Counting)); }
        Measure.Zone = "";
    }, 60);
}
