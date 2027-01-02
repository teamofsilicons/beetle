using System.Globalization;

namespace Beetle.Core.Tests;

/// <summary>What has to be settled before Beetle opens, reports, blocking, and one's data (docs/trust.md).</summary>
public class TrustTests
{
    private static J O(params (string, J?)[] f) => J.Obj(f);
    private static J Stand(string state, string? next, bool must, params (string, J?)[] more) => more.Aggregate(O(("state", state), ("next", next), ("must", must), ("words", O(("title", "…")))), (j, f) => j.With(f.Item1, f.Item2 ?? J.Null));
    /// <summary>A Beetle whose answers go by how somebody stands: nothing but the steps is answered while they must.</summary>
    private sealed class Gate
    {
        public J Now = Stand("ok", null, false);
        public Dictionary<string, J> Of = [];
        public bool Hears;
        public J By(string? id) => id is not null && Of.TryGetValue(id, out var j) ? j : Now;
        public Gate(Town t)
        {
            t.More = id => O(("trust", O(("state", By(id)["state"]), ("next", By(id)["next"]), ("must", By(id)["must"]))));
            t.B.On("GET", "/api/trust", a => By(t.By(a))).On("GET", "/api/blocks", O(("items", J.Arr()), ("words", O(("title", "Blocked")))));
            foreach (var path in new[] { "/api/rail", "/api/inbox", "/api/silicons" })
                t.B.On("GET", path, a => By(t.By(a)).B("must") ? FakeBeetle.Wrong(403, "agree_first", "First a step.") : path == "/api/rail" ? O(("dm", true), ("items", J.Arr(t.List(t.By(a)!)))) : O(("items", J.Arr()), ("invitations", J.Arr())));
            t.B.On("GET", "/api/feed", a => By(t.By(a)).B("must") && !Hears ? FakeBeetle.Wrong(403, "agree_first", "First a step.") : t.Feeds[t.By(a)!] = new FakeBeetle.Pipe());
        }
    }

    // ---------- words ----------

    [Fact]
    public void A_text_has_its_links_days_and_names_filled_in()
    {
        var links = O(("terms", "/terms"), ("privacy", "mailto:help@example.com?subject=Hi"));
        Assert.Equal([("I agree to the ", null), ("terms", "/terms"), (" and [rules]. Write to ", null), ("help@example.com", "mailto:help@example.com?subject=Hi")], TrustWords.Pieces("I agree to the [terms] and [rules]. Write to [privacy]", links));
        Assert.Equal("Block Bo? {other}", TrustWords.Filled("Block {name}? {other}", ("name", "Bo")));
        Assert.Equal(("With us:", " a while"), TrustWords.Start("With us: a while"));
        Assert.Equal(("", "Nothing"), TrustWords.Start("Nothing"));
    }

    [Fact]
    public void A_day_is_written_as_their_language_writes_it()
    {
        string In(string at, string by) => TrustWords.LongDay(at, CultureInfo.GetCultureInfo(by));
        Assert.Equal(["March 4, 1990", "4 March 1990", "4. März 1990"], new[] { "en-US", "en-GB", "de-DE" }.Select(c => In("1990-03-04", c)));
        Assert.Equal(["March 4", "4. März"], new[] { "en-US", "de-DE" }.Select(c => In("03-04", c)));
        // Where the language's own calendar counts other years, a birth date is still of the one everybody signs with.
        Assert.Contains("1990", In("1990-03-04", "th-TH"));
        Assert.Equal(["month,day,year", "day,month,year", "year,month,day"], new[] { "en-US", "de-DE", "ja-JP" }.Select(c => string.Join(',', TrustWords.Order(CultureInfo.GetCultureInfo(c)))));
        Assert.Equal((12, "März"), (TrustWords.Months(CultureInfo.GetCultureInfo("de-DE")).Count, TrustWords.Months(CultureInfo.GetCultureInfo("de-DE"))[2]));
    }

    [Fact]
    public void Only_a_day_there_was_is_a_birth_date()
    {
        var now = new DateTimeOffset(2027, 1, 2, 12, 0, 0, TimeSpan.Zero);
        Assert.Equal("1990-03-04", TrustWords.Day("4", "3", "1990", now));
        Assert.Equal("2000-02-29", TrustWords.Day("29", "02", "2000", now));
        Assert.Equal("1990-03-04", TrustWords.Day("٤", "3", "١٩٩٠", now));
        // Somebody of any age: who is too young only the server says.
        Assert.Equal("2026-12-31", TrustWords.Day("31", "12", "2026", now));
        foreach (var (d, m, y) in new[] { ("29", "2", "2001"), ("31", "4", "1990"), ("4", "3", "90"), ("4", "13", "1990"), ("", "3", "1990"), ("4", "3", "2027") }) Assert.Null(TrustWords.Day(d, m, y, now));
    }

    [Fact]
    public void A_letter_chooses_the_next_month_that_begins_with_it()
    {
        string[] all = ["January", "February", "March", "April", "May", "June", "July"];
        Assert.Equal([0, 5, 6, 0, 2, null, null], new[] { (-1, "j"), (0, "J"), (5, "j"), (6, "j"), (4, "m"), (0, "x"), (0, " ") }.Select(x => TrustWords.Next(all, x.Item1, x.Item2)));
    }

    // ---------- the steps ----------

    [Fact]
    public void Nothing_is_read_until_the_steps_are_done_and_then_all_of_it_is() => Town.With(async t =>
    {
        var g = new Gate(t) { Now = Stand("ok", "age", true) };
        t.B.On("POST", "/api/trust/age", a => g.Now = Stand("ok", "terms", true, ("version", "v1"))).On("POST", "/api/trust/agree", _ => g.Now = Stand("ok", null, false));
        using var all = t.Open();
        var ana = (await Town.In(all, "c:ana")).Hub;
        all.Begin();
        await Until.True(() => ana.Trust.Now is not null && ana.Repo.Deaf);
        Assert.Equal((true, "age", false), (ana.Trust.Must, ana.Trust.Now!.S("next"), ana.Repo.Loaded));
        Assert.Empty(t.Of("/api/rail"));
        Assert.Contains(t.Of("/api/trust"), a => a.Request.Headers.GetValues("Beetle-Knows").Single() == "orgs, trust");
        await ana.Trust.Born("1990-03-04");
        Assert.Equal("""{"birth":"1990-03-04"}""", t.Of("/api/trust/age").Single().Body.ToString());
        Assert.Equal((true, "terms"), (ana.Trust.Must, ana.Trust.Now!.S("next")));
        await ana.Trust.Agree("v1", ["terms", "ai"]);
        Assert.Equal("""{"version":"v1","ticks":["terms","ai"]}""", t.Of("/api/trust/agree").Single().Body.ToString());
        await Until.True(() => ana.Repo is { Loaded: true, Connected: true, Items.Count: 1 });
        Assert.False(ana.Trust.Must);
        // Nowhere on this PC lies what they gave.
        Assert.DoesNotContain(Directory.EnumerateFiles(t.T["beetle"], "*", SearchOption.AllDirectories), f => File.ReadAllText(f).Contains("1990", StringComparison.Ordinal));
    });

    [Fact]
    public void An_answer_that_was_refused_brings_the_page() => Town.With(async t =>
    {
        var g = new Gate(t);
        using var all = t.Open();
        var ana = (await Town.In(all, "c:ana")).Hub;
        all.Begin();
        await Until.True(() => ana.Repo is { Loaded: true, Connected: true });
        g.Now = Stand("paused", null, true, ("act", "a_1"));
        t.B.On("GET", "/api/trust/acts", O(("items", J.Arr(O(("id", "a_0")), O(("id", "a_1"), ("title", "We’ve paused your account"))))));
        await ana.Repo.LoadRail();
        await Until.True(() => ana.Trust.State == "paused");
        // What was decided came as its id alone.
        Assert.Equal((true, "We’ve paused your account"), (ana.Trust.Must, ana.Trust.Now!["act"].S("title")));
        // What was on screen before is still known, for when it goes on.
        Assert.Single(ana.Repo.Items);
    });

    [Fact]
    public void Another_accounts_feed_brings_what_comes_while_one_is_stopped() => Town.With(async t =>
    {
        var g = new Gate(t);
        g.Of["c:ana"] = Stand("leaving", null, true, ("on", "2027-01-16T00:00:00Z"), ("why", "asked"));
        using var all = t.Open();
        var bo = (await Town.In(all, "c:bo")).Hub;
        var ana = (await Town.In(all, "c:ana")).Hub;
        all.Begin();
        await Until.True(() => bo.Repo.Connected);
        Assert.Equal((ana, bo), (all.Now, all.Hears));
        t.B.On("DELETE", "/api/my-data/leave", _ => { g.Of.Clear(); return O(("said", "Good to have you back.")); });
        Assert.Equal("Good to have you back.", await ana.Trust.Stay());
        await Until.True(() => ana.Repo.Connected && ana.Repo.Loaded);
        Assert.Equal((ana, false), (all.Hears, bo.Repo.Connected));
    });

    [Fact]
    public void Somebody_from_before_goes_on_hearing_of_messages_while_a_step_waits() => Town.With(async t =>
    {
        var g = new Gate(t) { Now = Stand("ok", "terms", true), Hears = true };
        using var all = t.Open();
        var ana = (await Town.In(all, "c:ana")).Hub;
        all.Begin();
        await Until.True(() => ana.Repo.Connected && ana.Trust.Now is not null);
        Assert.Equal((true, false), (ana.Trust.Must, ana.Repo.Deaf));
        Assert.NotNull(g);
    });

    [Fact]
    public void Who_is_turned_away_reads_why_before_everything_of_theirs_goes() => Town.With(async t =>
    {
        var g = new Gate(t) { Now = Stand("ok", "age", true) };
        t.B.On("POST", "/api/trust/age", a => { t.Whose.Remove(Town.Sid(a)!); return Stand("away", null, true, ("on", J.Null), ("keep", "sealed")); });
        using var all = t.Open();
        var ana = (await Town.In(all, "c:ana")).Hub;
        List<Gone> over = [];
        all.Over += over.Add;
        all.Begin();
        await Until.True(() => ana.Trust.Now is not null);
        await ana.Trust.Born("2015-03-04");
        Assert.Equal(("away", true), (ana.Trust.State, ana.Trust.Out));
        // Beetle ended the sign-in with that answer. The page is still there, and nobody is told that they were signed out.
        await Assert.ThrowsAsync<ApiError>(() => ana.Api.Get("/api/me"));
        await Task.Delay(50);
        Assert.Equal((ana, 0), (all.Now, over.Count));
        Assert.Equal("away", ana.Trust.State);
        ana.Trust.Leave();
        Assert.Empty(all.All);
        // From now on this PC says so, whoever signs in.
        await all.Now.Api.Post("/api/auth/app/redeem", O(("code", "c:bo")));
        Assert.Equal("sealed", t.Of("/api/auth/app/redeem").Last().Request.Headers.GetValues("Beetle-Age").Single());
        Assert.NotNull(g);
    });

    [Fact]
    public void What_an_app_keeps_of_it_goes_to_beetle_only() => Town.With(async t =>
    {
        using var all = t.Open();
        all.Prefs[Trust.Kept] = "sealed";
        t.B.On("GET", "/picture", O());
        await all.Now.Api.Get("https://elsewhere.test/picture");
        Assert.False(t.Of("/picture").Single().Request.Headers.Contains("Beetle-Age"));
    });

    [Fact]
    public void A_coming_change_is_a_card_until_it_was_read() => Town.With(async t =>
    {
        var g = new Gate(t) { Now = Stand("ok", null, false, ("coming", O(("items", J.Arr(O(("doc", "terms")))))), ("remind", O(("title", "Our rules"))), ("news", O(("reports", 1), ("acts", 2)))) };
        t.B.On("POST", "/api/trust/seen", a => g.Now = g.Now.With(a.Body.S("what"), a.Body.S("what") == "coming" ? O(("items", J.Arr())) : J.Null));
        using var all = t.Open();
        var ana = (await Town.In(all, "c:ana")).Hub;
        await Until.True(() => ana.Trust.Card is not null);
        Assert.Equal(("coming", 3), (ana.Trust.Card, ana.Trust.News));
        await ana.Trust.Seen("coming");
        Assert.Equal("remind", ana.Trust.Card);
        await ana.Trust.Seen("remind");
        Assert.Null(ana.Trust.Card);
    });

    [Fact]
    public void A_beetle_from_before_has_no_terms_and_isnt_asked_for_them() => Town.With(async t =>
    {
        using var all = t.Open();
        var ana = (await Town.In(all, "c:ana")).Hub;
        Assert.Equal((false, true, false), (ana.Trust.Must, ana.Repo.Loaded, ana.Repo.Me!.Terms));
        Assert.Empty(t.Of("/api/trust"));
        Assert.Empty(t.Of("/api/blocks"));
    });

    // ---------- blocking ----------

    [Fact]
    public void Somebody_is_blocked_and_what_stays_open_is_offered() => Town.With(async t =>
    {
        _ = new Gate(t);
        t.Lists["c:ana"] = [Town.Chat("c:bo", "Bo", 4), Town.Chat("s:scout", "Scout", 1).With("role", "custodian").With("id", "si:scout"), Town.Chat("s:pebble", "Pebble").With("id", "si:pebble")];
        t.B.On("PUT", "/api/blocks/c%3Abo", _ => O(("block", O(("id", "c:bo"), ("uuid", "u-bo"), ("name", "Bo"), ("kind", "carbon"), ("calls", false))), ("still", O(("guests", J.Arr(O(("handle", "scout"), ("name", "Scout")))))))).On("DELETE", "/api/blocks/c%3Abo", O(("ok", true)));
        using var all = t.Open();
        var ana = (await Town.In(all, "c:ana")).Hub;
        var b = ana.Trust.Blocks;
        await Until.True(() => b.Known);
        var bo = new Who("c:bo", "Bo", null, "carbon", "u-bo");
        // Not oneself, and not one's own silicon.
        Assert.Equal([true, false, false, true], new[] { bo, new Who("c:ana", "Ana"), new Who("si:scout", "Scout", null, "silicon"), new Who("si:pebble", "Pebble", null, "silicon") }.Select(b.May));
        Assert.Equal([("scout", "Scout")], await b.Add("c:bo"));
        Assert.Equal((true, true, true, false), (b.Has(bo), b.Has(new Who("c:bo-new", "Bo") { Uuid = "u-bo" }), b.Rings("c:bo"), b.May(bo)));
        await b.Take("c:bo");
        Assert.False(b.Has(bo));
    });

    [Fact]
    public void A_chat_with_somebody_blocked_counts_and_says_nothing()
    {
        var i = new RailItem(Town.Chat("c:bo", "Bo", 4).With("blocked", true));
        Assert.True(i.Blocked);
        Assert.False(Attention.Worth(new Entry { Role = "other", Text = "Hi" }, i, false));
        Assert.True(Attention.Worth(new Entry { Role = "other", Text = "Hi" }, i with { Blocked = false }, false));
    }

    [Fact]
    public void A_chat_with_somebody_blocked_is_shut_until_they_are_let_back() => Town.With(async t =>
    {
        _ = new Gate(t);
        t.Lists["c:ana"] = [Town.Chat("c:bo", "Bo").With("id", "c:bo"), Town.Chat("g:walk", "Walk").With("kind", "group")];
        t.B.On("PUT", "/api/blocks/c%3Abo", _ => O(("block", O(("id", "c:bo"), ("name", "Bo"), ("kind", "carbon"))))).On("DELETE", "/api/blocks/c%3Abo", O(("ok", true)));
        using var all = t.Open();
        var ana = (await Town.In(all, "c:ana")).Hub;
        await Until.True(() => ana.Trust.Blocks.Known && ana.Repo.Loaded);
        var (bo, walk) = (ana.Chats.Of("c:bo"), ana.Chats.Of("g:walk"));
        Assert.Equal((false, false), (bo.Shut, walk.Shut));
        await ana.Trust.Blocks.Add("c:bo");
        // A group they share stays open: only what they write in it is folded up.
        Assert.Equal((true, false), (bo.Shut, walk.Shut));
        await ana.Trust.Blocks.Take("c:bo");
        Assert.False(bo.Shut);
    });

    [Fact]
    public void What_somebody_blocked_writes_in_a_group_is_folded_up() => Town.With(async t =>
    {
        _ = new Gate(t);
        t.B.On("GET", "/api/blocks", O(("items", J.Arr(O(("id", "c:bo"), ("uuid", "u-bo"), ("name", "Bo"), ("kind", "carbon")))), ("words", O(("title", "Blocked")))));
        using var all = t.Open();
        var b = (await Town.In(all, "c:ana")).Hub.Trust.Blocks;
        await Until.True(() => b.Known);
        Entry By(string id, string who, string role = "other") => new() { Id = id, Role = role, Text = "Hi", From = new Who(who, "Bo", null, "carbon", who == "c:bo-new" ? "u-bo" : null) };
        // Under another id as well, and never what one wrote oneself.
        Assert.Equal([true, true, false, false], new[] { By("1", "c:bo"), By("2", "c:bo-new"), By("3", "c:cy"), By("4", "c:bo", "user") }.Select(b.Folds));
        var f = new Fold(By("1", "c:bo").From!, ["1"]);
        Assert.True(f.Takes(By("2", "c:bo")));
        Assert.False(f.Takes(By("3", "c:cy")));
        Assert.Equal(["1", "2"], f.And(By("2", "c:bo")).Ids);
        Assert.True(f.And(By("2", "c:bo")).Same(new(f.Who, ["1", "2"])));
        Assert.False(f.Same(f.And(By("2", "c:bo"))));
    });

    [Fact]
    public void Report_is_on_what_others_wrote_where_beetle_takes_reports()
    {
        var dm = new Features(O(("dm", true)));
        Entry Of(string role, string? code = "MC-1") => new() { Id = "1", Code = code, Role = role, Text = "Hi", Deletable = true };
        Assert.Equal([Act.Report, Act.Delete], Acts.For(Of("other"), dm, true).TakeLast(2));
        // A silicon's too, and not one's own, one that never arrived, or where an older Beetle has no reports.
        Assert.Contains(Act.Report, Acts.For(Of("silicon"), dm, true));
        foreach (var without in new[] { Acts.For(Of("user"), dm, true), Acts.For(Of("other", null), dm, true), Acts.For(Of("other"), dm) }) Assert.DoesNotContain(Act.Report, without);
    }

    // ---------- one's data ----------

    [Fact]
    public void A_copy_is_looked_at_until_it_is_there() => Town.With(async t =>
    {
        _ = new Gate(t);
        var (every, looks) = (MyData.Every, 0);
        MyData.Every = TimeSpan.FromMilliseconds(20);
        try
        {
            var leave = O(("confirm", "c:ana"), ("silicons", J.Arr()), ("orgs", J.Arr(O(("org_id", "acme"), ("must", J.Null)))));
            J With(string state)
            {
                var copy = O(("state", state), ("file", "/api/my-data/copy/file"), ("words", O(("title", "A copy"))));
                return O(("title", "Your data"), ("copy", copy), ("leave", leave));
            }
            t.B.On("GET", "/api/my-data", _ => With(looks == 0 ? "none" : looks > 2 ? "ready" : "making")).On("POST", "/api/my-data/copy", _ => { looks = 1; return O(("copy", O(("state", "making")))); });
            using var all = t.Open();
            using var m = new MyData((await Town.In(all, "c:ana")).Hub);
            m.Changed += () => { if (looks > 0) looks++; };
            await m.Read();
            Assert.Equal("none", m.Copy.S("state"));
            await m.Begin();
            Assert.Equal(("making", "A copy"), (m.Copy.S("state"), m.Copy["words"].S("title")));
            looks = 3;
            await Until.True(() => m.Copy.S("state") == "ready");
            Assert.Equal([true, true, false], new[] { "c:ana", " C:Ana ", "ana" }.Select(m.Sure));
            Assert.Null(m.Wall);
        }
        finally { MyData.Every = every; }
    });

    [Fact]
    public void An_only_owner_is_told_what_has_to_be_settled_first() => Town.With(async t =>
    {
        _ = new Gate(t);
        t.B.On("GET", "/api/my-data", O(("copy", O(("state", "none"))), ("leave", O(("confirm", "c:ana"), ("blocked", O(("code", "offer_ownership"), ("message", "Acme needs an owner.")))))));
        using var all = t.Open();
        using var m = new MyData((await Town.In(all, "c:ana")).Hub);
        await m.Read();
        Assert.Equal("Acme needs an owner.", m.Wall!.S("message"));
    });

    // ---------- reporting ----------

    [Fact]
    public void A_report_shows_what_goes_before_it_goes() => Town.With(async t =>
    {
        _ = new Gate(t);
        var old = true;
        t.B.On("GET", "/api/reports/kinds", O(("title", "What’s wrong?"), ("kinds", J.Arr(O(("id", "scam"), ("label", "Scam")), O(("id", "copyright"), ("label", "Copyright"), ("asks", J.Arr(O(("id", "work")))))))))
            .On("POST", "/api/reports/look", a => O(("look", a.Body.B("words") ? "whole" : "without"), ("sends", J.Arr(O(("label", "Written by"), ("value", "Bo (c:bo)")))), ("can", O(("without", true)))))
            .On("POST", "/api/reports", a => old ? FakeBeetle.Wrong(409, "look_again", "Look at what is sent once more.") : O(("report", O(("no", "R-1"))), ("thanks", O(("title", "Thank you"))), ("block", O(("id", "c:bo"), ("label", "Block Bo")))));
        using var all = t.Open();
        var r = new Reporting((await Town.In(all, "c:ana")).Hub, About.Message("c:bo", "dm-1", ["dm-2"]));
        await r.Open();
        Assert.Equal((Reporting.Step.Kind, 2), (r.At, r.Kinds.Count));
        // Nothing is looked up before they chose.
        await r.Next();
        Assert.Empty(t.Of("/api/reports/look"));
        r.Pick("scam");
        await r.Next();
        Assert.Equal("""{"about":{"type":"message","chat":"c:bo","message":"dm-1","also":["dm-2"]},"words":true,"kind":"scam"}""", t.Of("/api/reports/look").Single().Body.ToString());
        await r.With(false);
        Assert.Equal((Reporting.Step.Sees, false, "without"), (r.At, r.Whole, r.Look.S("look")));
        r.More = "  They asked for my password. ";
        // It lay open for a day: what goes is shown once more, and not sent by itself.
        await r.Send();
        Assert.Equal((Reporting.Step.Sees, "look_again", 3), (r.At, r.Problem!.Code, t.Of("/api/reports/look").Count()));
        old = false;
        await r.Send();
        Assert.Equal((Reporting.Step.Thanks, "Block Bo"), (r.At, r.Said["block"].S("label")));
        Assert.Equal(("without", "They asked for my password."), (t.Of("/api/reports").Last().Body.S("look"), t.Of("/api/reports").Last().Body.S("words")));
    });

    /// <summary>"Something else" says nothing by itself: its own line asks for words, and nothing goes without them.</summary>
    [Fact]
    public void A_kind_with_a_line_of_its_own_needs_words() => Town.With(async t =>
    {
        _ = new Gate(t);
        t.B.On("GET", "/api/reports/kinds", O(("words", "Anything to add?"), ("kinds", J.Arr(O(("id", "scam")), O(("id", "other"), ("words", "Tell us what’s wrong."))))))
            .On("POST", "/api/reports/look", O(("look", "seen"))).On("POST", "/api/reports", O(("thanks", O(("title", "Thank you")))));
        using var all = t.Open();
        var r = new Reporting((await Town.In(all, "c:ana")).Hub, About.Group("g1"));
        await r.Open();
        r.Pick("scam");
        Assert.Equal(("Anything to add?", true), (r.Over, r.Ready));
        r.Pick("other");
        await r.Next();
        Assert.Equal(("Tell us what’s wrong.", false), (r.Over, r.Ready));
        r.More = "  \n ";
        await r.Send();
        Assert.Equal((Reporting.Step.Sees, 0), (r.At, t.Of("/api/reports").Count()));
        r.More = "It writes in my name.";
        Assert.True(r.Ready);
        await r.Send();
        Assert.Equal((Reporting.Step.Thanks, "It writes in my name."), (r.At, t.Of("/api/reports").Single().Body.S("words")));
    });

    // ---------- the mark "AI" ----------

    /// <summary>Everybody who may use one has it among theirs, and only its maker knows by themself what it is.</summary>
    [Fact]
    public void In_an_organization_only_its_maker_goes_without_the_mark() => Town.With(async t =>
    {
        static J One(string handle, string role, J? org, string? maker) => O(("handle", handle), ("id", "si:" + handle), ("role", role), ("org", org ?? J.Null), ("maker", maker is null ? J.Null : O(("id", maker), ("name", maker))));
        var acme = O(("org_id", "acme"), ("name", "Acme"));
        J[] mine = [One("atlas.acme", "custodian", acme, "c:ana.acme"), One("pebble.acme", "custodian", acme, "c:dev.acme"), One("ledger.acme", "custodian", acme, null)];
        t.B.On("GET", "/api/silicons", a => O(("items", J.Arr(t.By(a) == "c:ana.acme" ? mine : [One("scout", "custodian", null, null), One("pebble.acme", "guest", null, null)]))));
        t.Lists["c:ana.acme"] = [Town.Chat("s:heron.acme", "Heron").With("id", "si:heron.acme").With("role", "custodian")];
        t.Lists["c:ana"] = [Town.Chat("s:nova", "Nova").With("id", "si:nova").With("role", "custodian")];
        using var all = t.Open();
        var work = (await Town.In(all, "c:ana.acme")).Hub.Repo;
        await Until.True(() => work.Silicons.Count == 3 && work.Items.Count == 1);
        static Who Si(string id) => new("si:" + id, id, null, "silicon");
        Assert.Equal([true, false, false, false], new[] { "atlas.acme", "pebble.acme", "ledger.acme", "heron.acme" }.Select(h => work.Made(Si(h))));
        Assert.Equal((true, false), (work.Made(new("s:atlas.acme", "Atlas", null, "silicon")), work.Made(new("s:pebble.acme", "Pebble", null, "silicon"))));
        // What may be done with one goes by access, as before: none of these is reported or blocked.
        Assert.All(new[] { "atlas.acme", "pebble.acme", "ledger.acme", "heron.acme" }, h => Assert.True(work.Mine(Si(h))));
        // Of their own account: each of theirs, also one that only the list of chats knows yet. Not one they are a guest of.
        var own = (await Town.In(all, "c:ana")).Hub.Repo;
        await Until.True(() => own.Silicons.Count == 2 && own.Items.Count == 1);
        Assert.Equal([true, true, false], new[] { "scout", "nova", "pebble.acme" }.Select(h => own.Made(Si(h))));
    });
}

/// <summary>The same against Beetle's own server, which puts an account into each state (npm run dev:orgs).</summary>
public class TrustLiveTests
{
    private static J O(params (string, J?)[] f) => J.Obj(f);
    private static void With(string who, Func<Hub, Func<string, J?, Task>, Task> what) => OrgLiveTests.With([who], async a =>
    {
        var hub = a.Now;
        async Task To(string state, J? more = null) { await hub.Api.Post("/api/dev/trust", (more ?? J.Obj()).With("to", state)); await hub.Trust.Ask(); }
        try { await what(hub, To); } finally { await hub.Api.Post("/api/dev/trust", O(("to", "ok"))); }
    });
    private static void There(J at, params string[] words) => Assert.All(words, w => Assert.False(at[w].Text.IsBlank(), $"{w} isn’t in {at}"));

    [OrgsFact]
    public void The_steps_as_beetle_says_them() => With("c:noor", async (h, to) =>
    {
        await to("new", null);
        var t = h.Trust.Now!;
        Assert.Equal((true, "ok", "age"), (h.Trust.Must, h.Trust.State, t.S("next")));
        There(t["words"], "title", "text", "button", "missing", "wrong", "tries");
        There(t["words"]["confirm"], "title", "text", "no", "yes");
        There(t["words"]["why"], "link", "text");
        Assert.Equal("bad_date", (await Assert.ThrowsAsync<ApiError>(() => h.Trust.Born("1990-02-31"))).Code);
        await h.Trust.Born("1990-03-04");
        t = h.Trust.Now!;
        Assert.Equal("terms", t.S("next"));
        There(t["words"], "title", "text", "more", "button", "open", "data", "out");
        var ticks = t["words"]["ticks"].Items.Select(x => x.S("id")).ToList();
        Assert.All(t["words"]["ticks"].Items, x => Assert.All(TrustWords.Pieces(x.S("text"), t["words"]["links"]), p => Assert.DoesNotContain("[", p.Words)));
        Assert.Equal("not_ticked", (await Assert.ThrowsAsync<ApiError>(() => h.Trust.Agree(t.S("version"), ticks.Take(1)))).Code);
        Assert.Equal("newer_terms", (await Assert.ThrowsAsync<ApiError>(() => h.Trust.Agree("2020-01-01", ticks))).Code);
        await h.Trust.Agree(t.S("version"), ticks);
        Assert.False(h.Trust.Must);
        await Until.True(() => h.Repo.Loaded);
    });

    [OrgsFact]
    public void Every_state_an_account_can_be_in() => With("c:rosa", async (h, to) =>
    {
        await to("coming", null);
        Assert.Equal("coming", h.Trust.Card);
        There(h.Trust.Now!["coming"], "text", "after", "button", "read");
        There(h.Trust.Now!["coming"]["items"][0], "title", "url");
        await h.Trust.Seen("coming");
        Assert.Null(h.Trust.Card);
        await to("remind", null);
        There(h.Trust.Now!["remind"], "title", "text", "button");
        await to("again", null);
        Assert.NotEmpty(h.Trust.Now!["words"]["changes"].Items);
        await to("away-with-things", null);
        Assert.Equal(("away", false), (h.Trust.State, h.Trust.Out));
        There(h.Trust.Now!["words"], "title", "text", "slip", "copy", "out");
        await to("paused", null);
        Assert.Equal((true, "paused"), (h.Trust.Must, h.Trust.State));
        There(h.Trust.Now!["words"], "title", "text", "why", "object", "copy", "out");
        var act = h.Trust.Now!["act"];
        There(act, "id", "title", "words");
        There(act["rule"], "title", "url");
        Assert.True(act["object"].B("open"));
        There((await h.Trust.Object(act.S("id"), "They had asked me to."))["object"]["said"], "words", "text");
        await h.Api.Post("/api/dev/trust", O(("to", "answered"), ("kept", true)));
        There((await h.Trust.Acts())[0]["object"]["said"]["answer"], "title", "words");
        await to("closed", null);
        Assert.Equal("closed", h.Trust.State);
        await to("leaving", null);
        Assert.Equal(("leaving", "asked"), (h.Trust.State, h.Trust.Now!.S("why")));
        There(h.Trust.Now!["words"], "title", "text", "keep", "copy", "out");
        Assert.False((await h.Trust.Stay()).IsBlank());
        Assert.False(h.Trust.Must);
        await to("settled", null);
        // One of each. A stand-in that has been tried before has older ones as well.
        Assert.InRange(h.Trust.News, 2, 1000);
        var r = (await h.Trust.Reports())[0];
        There(r, "id", "no");
        There(r["result"], "text", "words");
        await h.Trust.Seen("reports");
        await h.Trust.Seen("acts");
        Assert.Equal(0, h.Trust.News);
    });

    [OrgsFact]
    public void A_report_a_block_and_a_copy() => With("c:rosa", async (h, to) =>
    {
        await to("ok", null);
        var r = new Reporting(h, About.Of(new Who("c:noor", "Noor")));
        await r.Open();
        There(r.Words, "title", "text", "send", "cancel", "words");
        There(r.Words["sent"], "title", "text", "without");
        r.Pick("copyright");
        await r.Next();
        Assert.NotEmpty(r.Look["sends"].Items);
        await r.Send();
        Assert.Equal((Reporting.Step.Sees, "asked", "work"), (r.At, r.Problem?.Code, r.Missing));
        r.Back();
        r.Pick("scam");
        await r.Next();
        await r.Send();
        Assert.Equal(Reporting.Step.Thanks, r.At);
        There(r.Said["thanks"], "title", "text", "button");
        var b = h.Trust.Blocks;
        await b.Needs();
        foreach (var part in new[] { "ask", "still", "unblock" }) Assert.NotEmpty(b.Words[part].Fields);
        There(b.Words, "title", "none", "done", "undo", "calls");
        Assert.Equal("c:noor", r.Said["block"].S("id"));
        await b.Add("c:noor");
        await b.Read();
        Assert.Equal("c:noor", b.All.Single().Id);
        await b.Take("c:noor");
        Assert.Empty(b.All);
        using var m = new MyData(h);
        await m.Read();
        There(m.Copy["words"], "title", "text", "button", "making", "ready", "get", "again", "retry");
        There(m.Leave["words"], "title", "text", "confirm", "button", "keep", "goes_title", "stays_title");
        Assert.Equal("c:rosa", m.Leave.S("confirm"));
        await m.Begin();
        for (var n = 0; n < 200 && m.Copy.S("state") == "making"; n++) await Task.Delay(100);
        Assert.Equal("ready", m.Copy.S("state"));
        using var file = new MemoryStream();
        await m.Download(file);
        Assert.Equal("PK"u8.ToArray(), file.ToArray()[..2]);
    });
}
