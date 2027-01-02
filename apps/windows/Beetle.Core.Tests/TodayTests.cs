namespace Beetle.Core.Tests;

/// <summary>What Beetle wears on a day that is celebrated, and when it is asked (docs/celebrations.md).</summary>
public class TodayTests
{
    private static J Pic(string name, int w = 40, int h = 40) => J.Obj(("svg", $"/celebrate/{name}.svg?v=1"), ("png", $"/celebrate/{name}.png?v=1"), ("width", w), ("height", h));
    internal static J Lamps(string day = "2027-10-29") => J.Obj(("day", day), ("again_in", 3600),
        ("look", J.Obj(("pictures", J.Obj(("garland", Pic("lamps-garland", 640, 24)), ("charm", Pic("lamps-charm")))), ("title", "Happy Lamps"),
            ("opening", J.Obj(("words", "Happy Lamps"), ("moves", "rise"), ("shapes", J.Texts(["glow", "cube", "dot"])), ("colours", J.Texts(["#f4b43a", "red", "#f08a2c"])))))),
        ("place", J.Arr(J.Obj(("kind", "advert"), ("id", "x"), ("title", "Buy"), ("picture", Pic("x"))), J.Obj(("kind", "celebration"), ("id", "celebration-1"), ("title", "Happy Lamps, Ana"), ("picture", Pic("lamps", 320, 180)), ("alt", "Lamps burning"), ("press", J.Null)))));
    private static J Nothing(string day = "2027-10-29") => J.Obj(("day", day), ("again_in", 3600), ("look", J.Null), ("place", J.Arr()));

    private sealed class One
    {
        public readonly Town T;
        public readonly Hub Hub;
        public DateTimeOffset Now = new(2027, 10, 29, 10, 0, 0, TimeSpan.Zero);
        public J Says = Lamps();
        public bool Away;
        public Today Day;
        public int Asked => T.Of("/api/today").Count();
        public One(Town t, Hub h)
        {
            (T, Hub, Day) = (t, h, new Today(h, () => Now));
            t.B.On("GET", "/api/today*", _ => Away ? FakeBeetle.Wrong(503, "busy", "Not now.") : Says)
                .On("POST", "/api/today/close*", _ => Away ? FakeBeetle.Wrong(503, "busy", "Not now.") : Says = Nothing());
        }
        public async Task Seen() { Day.Looks(true); await Until.True(() => !Day.Asking); }
        /// <summary>Beetle is started again.</summary>
        public void Anew() => Day = new Today(Hub, () => Now);
    }
    private static void With(Func<One, Task> what) => Town.With(async t => await what(new One(t, (await Town.In(t.Open(), "c:ana")).Hub)));

    [Fact]
    public void What_is_known_is_shown_and_the_rest_left_out() => With(async o =>
    {
        await o.Seen();
        var (look, place) = (o.Day.Look!, o.Day.Place!);
        Assert.Contains("zone=", o.T.Of("/api/today").Single().Path);
        Assert.Equal(("/celebrate/lamps-garland.png?v=1", 640d, 24d), (look.Garland!.Url, look.Garland.Width, look.Garland.Height));
        Assert.Equal(("celebration-1", "Happy Lamps, Ana", "Lamps burning"), (place.Id, place.Title, place.Alt));
        Assert.Null(place.Press);
        Assert.Equal("rise", look.Opening!.Moves);
        Assert.Equal(["glow", "dot"], look.Opening.Shapes);
        Assert.Equal([0xf4b43au, 0xf08a2cu], look.Opening.Colours);
        // A way to move that isn't known, and parts that are missing.
        o.Says = J.Obj(("day", "2027-10-29"), ("again_in", 10), ("look", J.Obj(("pictures", J.Obj()), ("title", "Hi"), ("opening", J.Obj(("words", "Hi"), ("moves", "explode"))))), ("place", J.Arr(J.Obj(("kind", "celebration"), ("id", "n")))));
        o.Day.Heard();
        await Until.True(() => !o.Day.Asking);
        Assert.Null(o.Day.Place);
        Assert.Equal((null, null, null), (o.Day.Look!.Garland, o.Day.Look.Charm, o.Day.Look.Opening!.Moves));
    });

    [Fact]
    public void A_picture_that_cant_be_had_is_left_out() => With(async o =>
    {
        var was = Today.Bring;
        Today.Bring = (_, url) => Task.FromResult<object?>(url.Contains("garland") || url.Contains("/lamps.png") ? null : url);
        try { await o.Seen(); } finally { Today.Bring = was; }
        Assert.Null(o.Day.Place);
        Assert.Null(o.Day.Look!.Garland);
        Assert.NotNull(o.Day.Look.Charm);
    });

    [Fact]
    public void It_is_asked_only_while_somebody_looks_and_no_more_often_than_it_needs() => With(async o =>
    {
        o.Day.Looks(false);
        o.Day.Heard();
        Assert.Equal(0, o.Asked);
        await o.Seen();
        for (var i = 0; i < 100; i++) { o.Now += TimeSpan.FromSeconds(1); await o.Seen(); }
        Assert.Equal(1, o.Asked);
        // Away for a moment, then for longer.
        o.Day.Looks(false);
        await o.Seen();
        Assert.Equal(1, o.Asked);
        o.Day.Looks(false);
        o.Now += TimeSpan.FromMinutes(11);
        await o.Seen();
        Assert.Equal(2, o.Asked);
        // The day is over where they are.
        o.Now += TimeSpan.FromMinutes(61);
        await o.Seen();
        Assert.Equal(3, o.Asked);
        // Beetle says that something changed: at once, or when they look again.
        o.Day.Heard();
        await Until.True(() => !o.Day.Asking);
        Assert.Equal(4, o.Asked);
        o.Day.Looks(false);
        o.Day.Heard();
        Assert.Equal(4, o.Asked);
        await o.Seen();
        Assert.Equal(5, o.Asked);
    });

    [Fact]
    public void The_next_start_has_it_at_once_and_another_day_does_not() => With(async o =>
    {
        await o.Seen();
        o.Away = true;
        o.Anew();
        await o.Seen();
        Assert.Equal("celebration-1", o.Day.Place?.Id);
        // Tomorrow, and it can't be asked: as always.
        o.Now += TimeSpan.FromDays(1);
        await o.Seen();
        Assert.True(o.Day.Known);
        Assert.Null(o.Day.Look);
        Assert.Null(o.Day.Place);
        o.Anew();
        await o.Seen();
        Assert.False(o.Day.Known);
        // It isn't asked again and again while it can't be reached.
        var asked = o.Asked;
        for (var i = 0; i < 50; i++) { o.Now += TimeSpan.FromSeconds(1); await o.Seen(); }
        Assert.Equal(asked, o.Asked);
        o.Away = false;
        o.Now += TimeSpan.FromSeconds(20);
        await o.Seen();
        Assert.NotNull(o.Day.Place);
        // Nothing of it stays with who signs out.
        o.Hub.Prefs.ClearForSignOut();
        Assert.True(o.Hub.Prefs[Today.Kept].IsNull);
    });

    [Fact]
    public void It_opens_once_a_day() => With(async o =>
    {
        await o.Seen();
        Assert.Equal("Happy Lamps", o.Day.Open()?.Words);
        Assert.Null(o.Day.Open());
        o.Anew();
        await o.Seen();
        Assert.Null(o.Day.Open());
        o.Says = Lamps("2027-10-30");
        o.Now += TimeSpan.FromDays(1);
        await o.Seen();
        Assert.NotNull(o.Day.Open());
    });

    [Fact]
    public void Closed_all_of_it_goes_at_once() => With(async o =>
    {
        await o.Seen();
        var g = o.Day.Place!;
        var closing = o.Day.Close(g);
        Assert.Equal((null, null), (o.Day.Look, o.Day.Place));
        await closing;
        Assert.Equal("celebration-1", o.T.Of("/api/today/close").Single().Body.S("id"));
        o.Anew();
        o.Away = true;
        await o.Seen();
        Assert.Null(o.Day.Place);
        // What couldn't be said is asked for again, and what Beetle says counts.
        (o.Away, o.Says) = (false, Lamps());
        o.Day.Heard();
        await Until.True(() => o.Day.Place is not null);
        o.Away = true;
        await o.Day.Close(o.Day.Place!);
        Assert.Null(o.Day.Place);
    });

    /// <summary>The page Beetle opens with.</summary>
    [Fact]
    public void A_picture_never_jumps_in_late() => With(async o =>
    {
        // Nobody looked yet: nothing is waited for.
        using (var s = new Spot(o.Day)) Assert.Equal((false, null), (s.Waits, s.Shows));
        o.Day.Looks(true);
        using (var s = new Spot(o.Day))
        {
            Assert.True(s.Waits);
            await Until.True(() => o.Day.Known);
            Assert.Equal((false, "celebration-1"), (s.Waits, s.Shows?.Id));
            // From then on it follows.
            await o.Day.Close(s.Shows!);
            Assert.Null(s.Shows);
        }
        o.Says = Lamps();
        o.Hub.Prefs[Today.Kept] = J.Null;
        o.Anew();
        o.Day.Looks(true);
        using (var s = new Spot(o.Day))
        {
            o.Now += TimeSpan.FromSeconds(1);
            await Until.True(() => o.Day.Known);
            Assert.Null(s.Shows);
            // The next time somebody comes to the page it is there.
            using var next = new Spot(o.Day);
            Assert.NotNull(next.Shows);
        }
        // It can't be reached: as always, and at once.
        o.Hub.Prefs[Today.Kept] = J.Null;
        o.Away = true;
        o.Anew();
        o.Day.Looks(true);
        using (var s = new Spot(o.Day)) { await Until.True(() => !o.Day.Asking); Assert.Equal((false, null), (s.Waits, s.Shows)); }
    });

    [Fact]
    public void The_feed_says_it_to_the_account_it_is_about() => With(async o =>
    {
        o.Hub.Today.Looks(true);
        await Until.True(() => o.Hub.Today.Known);
        var asked = o.Asked;
        o.Hub.Repo.OnFeed(J.Obj(("type", "today")));
        await Until.True(() => o.Asked == asked + 1);
    });

    [Fact]
    public void Settings_say_the_servers_words_and_never_ask_for_a_year() => With(async o =>
    {
        J Now(string show, bool on, string? day, string? said = null) => J.Obj(("title", "Celebrations"), ("show", show), ("said", said),
            ("choices", J.Arr(J.Obj(("id", "here"), ("title", "Where I am"), ("text", "Near you.")), J.Obj(("id", "off"), ("title", "Off"), ("text", "None.")))),
            ("birthday", J.Obj(("title", "Celebrate my birthday"), ("on", on), ("day", day), ("text", "On {date} it is your day."), ("change", day is null ? J.Null : J.Obj(("text", "Wrong? Change it in your [Silicon Account], please."), ("url", "https://accounts.test/me"))),
                ("add", on && day is null ? J.Obj(("text", "Tell us the day."), ("button", "Add it"), ("day", "Day"), ("month", "Month"), ("save", "Save")) : J.Null))));
        o.T.B.On("GET", "/api/celebrations", Now("here", true, null)).On("PUT", "/api/celebrations", a => a.Body.Has("show") ? Now(a.Body.S("show"), true, null) : a.Body.Has("day") ? Now("here", true, a.Body.S("day"), "We’ll celebrate on {date}.") : Now("here", a.Body.B("birthday"), null));
        var c = new Celebrations(o.Hub);
        Assert.Equal(("Celebrations", null, null), (c.Title, c.About, c.BirthText));
        await c.Load();
        Assert.Equal(("here", "Near you.", "Tell us the day.", "Add it"), (c.Show, c.About, c.BirthText, c.Add?.S("button")));
        Assert.Null(await c.Choose("off"));
        Assert.Equal("None.", c.About);
        var date = TrustWords.LongDay("02-29");
        Assert.Equal($"We’ll celebrate on {date}.", await c.Born(2, 29));
        Assert.Equal("{\"day\":\"02-29\"}", o.T.Of("/api/celebrations").Last().Body.ToString());
        Assert.Equal(($"On {date} it is your day. Wrong? Change it in your [Silicon Account], please.", "https://accounts.test/me"), (c.BirthText, c.Url));
        Assert.Null(c.Add);
        Assert.Equal(["Silicon Account"], Celebrations.Pieces(c.BirthText!).Where(p => p.Link).Select(p => p.Words));
        await c.Birthday(false);
        Assert.Equal((false, null, null), (c.On, c.Day, c.Add));
        Assert.Equal((29, 30, 31), (Celebrations.Days(2), Celebrations.Days(4), Celebrations.Days(12)));
    });
}

/// <summary>The same with what Beetle's own server answers.</summary>
public class TodayLiveTests
{
    private static async Task Pretend(string query) { using var w = new HttpClient(); (await w.GetAsync($"{OrgsFact.At}/api/dev/today{query}")).EnsureSuccessStatusCode(); }

    [OrgsFact]
    public void A_festival_is_worn_closed_and_over_and_a_birthday_is_theirs() => OrgLiveTests.With(["c:noor"], async a =>
    {
        var hub = a.Now;
        var was = Today.Bring;
        Today.Bring = async (h, url) => await h.Api.Bytes(url);
        try
        {
            await Pretend("?day=2027-10-29&in=IN");
            var t = hub.Today;
            t.Looks(true);
            await Until.True(() => t.Known);
            Assert.Contains("Diwali", t.Look!.Title);
            Assert.Equal((640d, 40d, 320d), (t.Look.Garland!.Width, t.Look.Charm!.Width, t.Place!.Picture.Width));
            // A PNG, and three times as large.
            Assert.Equal((0x89, 960), (((byte[])t.Art(t.Place.Picture)!)[0], ((byte[])t.Art(t.Place.Picture)!)[18] * 256 + ((byte[])t.Art(t.Place.Picture)!)[19]));
            Assert.NotEmpty(t.Look.Opening!.Shapes);
            await t.Close(t.Place);
            Assert.Equal((null, null), (t.Look, t.Place));
            await Pretend("");

            var c = new Celebrations(hub);
            await c.Load();
            Assert.Contains(c.Choices, x => x.Id == c.Show);
            await c.Choose("off");
            Assert.Equal("off", c.Show);
            await c.Choose("here");
            await c.Birthday(false);
            await c.Birthday(true);
            Assert.NotNull(c.Add);
            await c.Born(10, 29);
            Assert.Equal("10-29", c.Day);
            Assert.DoesNotContain("{date}", c.BirthText);
            Assert.NotNull(c.Url);
            await Pretend("?day=2028-10-29&in=DE");
            t.Forget();
            t.Looks(true);
            await Until.True(() => t.Place is not null);
            Assert.NotNull(t.Place!.Press);
            await c.Birthday(false);
            Assert.Null(c.Day);
        }
        finally { Today.Bring = was; await Pretend(""); }
    });
}
