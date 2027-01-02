using Beetle.Core.Org;

namespace Beetle.Core.Tests;

/// <summary>In an organization: what its pages are read from, who can use a silicon, asking for one, and the rights to the shared Home.</summary>
public class OrgInsideTests
{
    private static J O(params (string, J?)[] f) => J.Obj(f);
    private static J Mine(string role = "owner", string may = "home usage configure make invite settings owners", string state = "ok") => O(("space", O(("kind", "organization"), ("name", "Acme"), ("org_id", "acme"))),
        ("org", O(("org_id", "acme"), ("name", "Acme"), ("role", role), ("state", state))), ("can", J.Obj(may.Split(' ').Where(w => w.Length > 0).Select(w => KeyValuePair.Create(w, (J)true)))));
    private static J Person(string id, string name, string role = "member", params string[] teams) => O(("uuid", "u-" + id), ("id", $"c:{id}.acme"), ("handle", id), ("name", name), ("role", role), ("teams", J.Arr(teams.Select(t => O(("id", "t-" + t), ("name", t))))));
    private static readonly J People = O(("all", true), ("members", J.Arr(Person("bea", "Bea", "member", "Design"), Person("ana", "Ana", "owner"), Person("zoe", "Zoë"), Person("cy", "Cy", "admin"))));
    private static readonly J Teams = O(("teams", J.Arr(O(("id", "t-Design"), ("name", "Design"), ("members", J.Texts(["u-bea"]))), O(("id", "t-Ops"), ("name", "Ops"), ("admin_team", true), ("members", J.Texts(["u-cy"]))))));
    private static J Who(J? use = null, bool open = false, params string[] lost) => O(("use", use ?? Use.Rest.Json), ("org_use", "everyone"), ("open", open), ("all", true), ("lost", J.Texts(lost)),
        ("people", J.Arr(O(("uuid", "u-ana"), ("id", "c:ana.acme"), ("name", "Ana"), ("why", "owner")), O(("uuid", "u-zoe"), ("id", "c:zoe.acme"), ("name", "Zoë"), ("why", "maker")), O(("uuid", "u-bea"), ("id", "c:bea.acme"), ("name", "Bea"), ("why", "team:t-Design")))),
        ("guests", J.Arr(O(("id", "c:sam"), ("name", "Sam"), ("by", O(("name", "Ana")))))));
    private static Use Design => Use.Only(new(["t-Design"], ["u-zoe"]));

    /// <summary>One account of an organization, and what Beetle answers it.</summary>
    private static void In(Func<Town, Accounts, Hub, Task> what, J? mine = null) => Town.With(async t =>
    {
        t.More = id => id.Contains('.') ? mine ?? Mine() : J.Null;
        t.B.On("GET", "/api/org/members", People).On("GET", "/api/org/teams", Teams).On("GET", "/api/silicon-requests", J.Obj(("items", J.Arr())));
        var all = t.Open();
        await what(t, all, (await Town.In(all, "c:ana.acme")).Hub);
    });

    // ---------- what a page is read from ----------

    [Fact]
    public void A_page_shows_what_is_known_and_reads_it_again_when_something_changed() => In(async (t, _, hub) =>
    {
        var n = 0;
        t.B.On("GET", "/api/org", _ => O(("org", O(("name", $"Acme {++n}")))));
        using var page = new OrgRead(hub, new("org", "/api/org"), new("teams", "/api/org/teams"), null);
        Assert.Equal(OrgRead.At.Reads, page.State);
        await page.Again();
        Assert.Equal((OrgRead.At.Here, "Acme 1"), (page.State, page["org"]["org"].S("name")));
        // The same page again: it is there at once.
        using var next = new OrgRead(hub, new Need("org", "/api/org"));
        Assert.Equal((OrgRead.At.Here, "Acme 1"), (next.State, next["org"]["org"].S("name")));
        // Several changes are read once.
        foreach (var what in new[] { "members", "teams", "silicons" }) hub.Repo.OnFeed(O(("type", "org"), ("change", what)));
        await Until.True(() => page["org"]["org"].S("name") == "Acme 3", "that both pages read it again");
        await Task.Delay(300);
        Assert.Equal(3, n);
    });

    /// <summary>Two pages read the same, or something was changed meanwhile: what was asked for last is what stays.</summary>
    [Fact]
    public void An_older_answer_that_comes_late_changes_nothing() => In(async (t, _, hub) =>
    {
        var (n, late) = (0, new TaskCompletionSource<J>());
        t.B.On("GET", "/api/org/guests", _ => ++n == 1 ? late.Task : (object)O(("is", "new")));
        var first = hub.Org.Read("/api/org/guests");
        await Until.True(() => n == 1);
        await hub.Org.Read("/api/org/guests");
        late.SetResult(O(("is", "old")));
        await first;
        Assert.Equal("new", hub.Org.Known("/api/org/guests")!.S("is"));
        // The same for a change that was answered while a page was being read.
        (n, late) = (0, new());
        first = hub.Org.Read("/api/org/guests");
        await Until.True(() => n == 1);
        hub.Org.Keep("/api/org/guests", O(("is", "changed")));
        late.SetResult(O(("is", "old")));
        await first;
        Assert.Equal("changed", hub.Org.Known("/api/org/guests")!.S("is"));
    });

    [Fact]
    public void A_page_says_when_it_isnt_theirs_or_isnt_there_or_is_from_before() => In(async (t, _, hub) =>
    {
        var org = FakeBeetle.Wrong(503, "organizations_unavailable", "Silicon Organizations isn’t answering.");
        t.B.On("GET", "/api/org", _ => org);
        using var page = new OrgRead(hub, new Need("org", "/api/org"));
        await page.Again();
        Assert.Equal((OrgRead.At.Missed, "organizations_unavailable"), (page.State, page.Problem!.Code));
        org = null;
        t.B.On("GET", "/api/org", _ => O(("org", O(("name", "Acme"))), ("state", "ok")));
        await page.Again();
        Assert.Equal((OrgRead.At.Here, null, false), (page.State, page.Old, page.Away));
        // No answer now: what was known stays, and says so.
        t.B.On("GET", "/api/org", _ => FakeBeetle.Wrong(502, "http_502", "Something went wrong at Beetle."));
        await page.Again();
        Assert.Equal((OrgRead.At.Here, "Acme", 502), (page.State, page["org"]["org"].S("name"), page.Old!.Status));
        // Beetle answers, and Silicon Organizations doesn't.
        t.B.On("GET", "/api/org", _ => O(("org", O(("name", "Acme"))), ("state", "old")));
        await page.Again();
        Assert.Equal((OrgRead.At.Here, null, true), (page.State, page.Old, page.Away));
        t.B.On("GET", "/api/org", _ => FakeBeetle.Wrong(403, "no_right", "Only owners and admins can see this."));
        await page.Again();
        Assert.Equal(OrgRead.At.Closed, page.State);
        t.B.On("GET", "/api/org", _ => FakeBeetle.Wrong(404, "not_found", "There is nobody like that."));
        await page.Again();
        Assert.Equal(OrgRead.At.Gone, page.State);
        // A part that isn't theirs, on a page that is.
        t.B.On("GET", "/api/org/invites", _ => FakeBeetle.Wrong(403, "no_right", "No."));
        using var some = new OrgRead(hub, new Need("invites", "/api/org/invites", J.Obj()));
        await some.Again();
        Assert.Equal(OrgRead.At.Here, some.State);
    });

    [Fact]
    public void Nothing_of_one_account_is_in_another_and_nothing_stays_when_rights_change() => In(async (t, all, acme) =>
    {
        t.B.On("GET", "/api/org", a => O(("org", O(("name", t.By(a))))));
        await acme.Org.Read("/api/org");
        var globex = (await Town.In(all, "c:ana.globex")).Hub;
        Assert.Null(globex.Org.Known("/api/org"));
        await globex.Org.Read("/api/org");
        Assert.Equal(("c:ana.acme", "c:ana.globex"), (acme.Org.Known("/api/org")!["org"].S("name"), globex.Org.Known("/api/org")!["org"].S("name")));
        acme.Org.Wish.Name = "Heron";
        Assert.Equal("", globex.Org.Wish.Name);
        // No owner of Acme any more: what they saw as one goes, here and nowhere else.
        List<string> news = [];
        acme.Org.News += news.Add;
        t.More = id => Mine(id == "c:ana.acme" ? "member" : "owner", id == "c:ana.acme" ? "" : "settings");
        acme.Repo.OnFeed(O(("type", "me")));
        await Until.True(() => acme.Repo.Me!.Org!.Role == "member");
        Assert.Null(acme.Org.Known("/api/org"));
        Assert.Equal(["me"], news);
        Assert.NotNull(globex.Org.Known("/api/org"));
        await all.SignOut(globex);
        Assert.Null(globex.Org.Known("/api/org"));
    });

    // ---------- choosing people ----------

    [Fact]
    public void Teams_and_people_are_chosen_together()
    {
        var (teams, people) = (Team.All(Teams), Member.All(People));
        var p = new Pick(Pick.Rows(teams, people, m => OrgWords.Always(m, new("u-zoe", "Zoë", false))), ["u-bea", "u-elsewhere"]);
        // Nobody can be taken out who can use it in any case; a team of admins needn't be chosen.
        Assert.Equal(["Design|1 person|False", "Ana|Owner, always|True", "Cy|Admin, always|True", "Zoë|Made it, always|True", "Bea|Design|False"], p.Shown.Select(r => $"{r.Name}|{r.About}|{r.Fixed}"));
        Assert.Equal(("Find a team or person", "Teams", "People", false), (p.FindWords, p.Heading("teams"), p.Heading("people"), p.Many));
        p.Press(p.Shown[0]);
        p.Press(p.Shown[1]);
        Assert.Equal(["Design", "Ana", "Cy", "Zoë", "Bea"], p.Shown.Where(p.In).Select(r => r.Name));
        // Somebody they don't see stays chosen.
        var got = p.Chosen(new([], ["u-bea", "u-elsewhere"]));
        Assert.Equal((new Chosen(["t-Design"], ["u-elsewhere", "u-bea"]), false), (got, got.Empty));
        Assert.Equal(["Design", "Bea"], got.Names(teams, people));
        // Found by a team's name, by a handle and without the dots on a letter; Enter takes the first.
        p.Find = "zoe";
        Assert.Equal(["Zoë"], p.Shown.Select(r => r.Name));
        Assert.False(p.First());
        p.Find = "design";
        Assert.Equal(["Design", "Bea"], p.Shown.Select(r => r.Name));
        Assert.True(p.First());
        Assert.Equal((false, ""), (p.In(p.Shown[0]), p.Find));
        p.Find = "nobody";
        Assert.Empty(p.Shown);

        var one = new Pick(Pick.Rows([], people), []) { One = true };
        Assert.Equal(("Choose one.", "Find a person", null), (one.Lacks, one.FindWords, one.Heading("people")));
        one.Press(one.Shown[0]);
        one.Press(one.Shown[1]);
        one.Press(one.Shown[1]);
        Assert.Equal((null, "Bea"), (one.Lacks, one.Shown.Single(one.In).Name));
    }

    // ---------- who can use a silicon ----------

    [Fact]
    public void Who_can_use_a_silicon_is_saved_at_once_and_can_be_undone() => In(async (t, _, hub) =>
    {
        var now = Who();
        t.B.On("GET", "/api/silicons", J.Obj(("items", J.Arr(O(("handle", "pebble.acme"), ("displayName", "Pebble"), ("role", "custodian"))))))
            .On("GET", "/api/silicons/pebble.acme/who", _ => now)
            .On("PUT", "/api/silicons/pebble.acme/who", a => now = Who(a.Body.Has("use") ? a.Body["use"] : now["use"], a.Body["open"].Flag ?? now.B("open"), a.Body["use"].S("who") == "chosen" ? ["Bea", "Cy", "Zoë", "Ana"] : []));
        await hub.Repo.LoadSilicons();
        using var w = new WhoUses(hub, "pebble.acme");
        await w.Read.Again();
        Assert.Equal(("Pebble", Use.Rest, "everyone", false), (w.Name, w.Use, w.Rest, w.Open));
        Assert.Equal(["Owner", "Made it", "Design"], w.People.Select(p => OrgWords.Why(p.Why, w.Teams, "Acme")));
        Assert.Equal(new Maker("u-zoe", "Zoë", false), w.Maker);
        Assert.Equal("c:sam · let in by Ana", w.Guests.Single().About);
        List<(string Words, Func<Task>? Back)> said = [];
        w.Said += (words, back) => said.Add((words, back));
        var saving = w.Save(Design);
        // There before Beetle has it.
        Assert.Equal(Design, w.Use);
        await saving;
        Assert.Equal("Bea and 3 others can’t use Pebble any more.", said.Single().Words);
        Assert.Equal("""{"use":{"teams":["t-Design"],"people":["u-zoe"],"who":"chosen"}}""", t.Of("/api/silicons/pebble.acme/who").Last().Body.ToString());
        Assert.Equal("chosen", hub.Repo.Silicon("pebble.acme")!.Raw["use"].S("who"));
        await said[0].Back!();
        Assert.Equal((Use.Rest, "Saved.", null), (w.Use, said[1].Words, said[1].Back));
        Assert.True(t.Of("/api/silicons/pebble.acme/who").Last().Body["use"].Has("who"));
        await w.Anyone(true);
        Assert.True(w.Open);
        await said[^1].Back!();
        Assert.False(w.Open);
    });

    [Fact]
    public void Changes_one_after_the_other_are_saved_in_that_order_and_one_that_fails_goes_back_alone() => In(async (t, _, hub) =>
    {
        var now = Who();
        List<string> order = [];
        t.B.On("GET", "/api/silicons/pebble.acme/who", _ => now).On("PUT", "/api/silicons/pebble.acme/who", a =>
        {
            order.Add(a.Body.ToString());
            if (a.Body.Has("open")) return FakeBeetle.Wrong(403, "no_right", "Only who manages it can change that.");
            return now = Who(a.Body["use"], now.B("open"));
        });
        using var w = new WhoUses(hub, "pebble.acme");
        await w.Read.Again();
        List<string> said = [];
        w.Said += (words, _) => said.Add(words);
        var all = new[] { w.Save(Use.Everyone), w.Anyone(true), w.Save(Design) };
        Assert.Equal((Design, true), (w.Use, w.Open));
        await Task.WhenAll(all);
        Assert.Equal((Design, false), (w.Use, w.Open));
        Assert.Equal(["Saved.", "Only who manages it can change that.", "Saved."], said);
        Assert.Equal(3, order.Count);
        Assert.Contains("everyone", order[0]);
        Assert.Contains("open", order[1]);
        // A guest is taken out, and the page reads who is left.
        t.B.On("DELETE", "/api/silicons/pebble.acme/share/guests/c%3Asam", _ => { now = now.With("guests", J.Arr()); return J.Obj(("ok", true)); });
        await w.TakeOut(w.Guests.Single());
        Assert.Empty(w.Guests);
    });

    [Fact]
    public void What_is_said_of_who_can_use_it()
    {
        Maker me = new("u", "Ana", true), zoe = new("z", "Zoë", false);
        Assert.Equal(["Owners and admins can always use it.", "You, owners and admins can always use it.", "Owners, admins and Zoë, who made it, can always use it."], new[] { null, me, zoe }.Select(OrgWords.AlwaysCan));
        Assert.Equal(["Nobody yet, so only owners and admins can use it.", "Nobody yet, so only you, owners and admins can use it.", "Nobody yet, so only Zoë, owners and admins can use it."], new[] { null, me, zoe }.Select(OrgWords.NobodyYet));
        Assert.Equal("Bea can’t use Pebble any more.", OrgWords.Lost(["Bea"], "Pebble"));
        Assert.Equal("Bea and Cy can’t use Pebble any more.", OrgWords.Lost(["Bea", "Cy"], "Pebble"));
        Assert.Equal(["Everyone", "Everyone", "Only owners and admins", "Design, Mila", "Only owners and admins"],
            new[] { OrgWords.For(Use.Everyone, null, "chosen"), OrgWords.For(Use.Rest, null, "everyone"), OrgWords.For(Use.Rest, null, "chosen"), OrgWords.For(Design, "Design, Mila", "everyone"), OrgWords.For(Use.Only(Chosen.Nobody), "", null) });
        Assert.Equal("Only these people can talk to Pebble. Acme’s other silicons can still read its files, so don’t keep secrets in it.", OrgWords.OnlyThese("Pebble", "Acme"));
    }

    // ---------- making one, or asking for one ----------

    [Fact]
    public void A_silicon_made_in_an_organization_belongs_to_it() => In(async (t, _, hub) =>
    {
        t.B.On("GET", "/api/ids/available*", a => J.Obj(("available", true), ("id", "si:pebble.acme"))).On("POST", "/api/silicons", _ => J.Obj(("request", J.Obj(("id", "sr_1"), ("state", "waiting")))));
        var m = new Creating(hub);
        Assert.Equal(".acme", m.After);
        m.Named("Pebble");
        await Until.True(() => m.IdOk);
        Assert.Equal("si:pebble.acme is free.", m.Hint);
        m.Use = Design;
        // The admin in whose name it would be made is signed in nowhere: it becomes a question.
        await m.Deploy();
        var sent = t.Of("/api/silicons").Last().Body;
        Assert.Equal(("pebble", "chosen", "t-Design"), (sent.S("handle"), sent["use"].S("who"), sent["use"]["teams"][0].Text));
        Assert.Equal((true, false, null, 0), (m.Wished, m.Failed, m.Made, m.Steps.Count));
        // One of their own says nothing of who may use it.
        t.Whose["sid-own"] = "c:ana";
        var own = new Creating(Make.Hub(t.T, new FakeBeetle().On("GET", "/api/ids/available*", J.Obj(("available", true))).On("POST", "/api/silicons", _ => FakeBeetle.Wrong(400, "bad", "No."))));
        own.Named("Pebble");
        await Until.True(() => own.IdOk);
        Assert.Equal(("", "si:pebble is free."), (own.After, own.Hint));
    });

    [Fact]
    public void Who_cant_make_one_asks_for_it_and_hears_what_became_of_it() => In(async (t, _, hub) =>
    {
        J Ask(string state, string title, string says, params (string, J?)[] more) => J.Obj(("items", J.Arr(O([("id", "sr_1"), ("state", state), ("title", title), ("says", says), ("org", "acme"), ("mine", true), ("may_answer", false), ("card", true),
            ("silicon", O(("id", "c:theo.acme"), ("kind", "carbon"), ("name", "Theo"))), ("wish", O(("id", "si:heron.acme"), ("name", "Heron"))), .. more]))));
        var now = J.Obj(("items", J.Arr()));
        t.B.On("GET", "/api/silicon-requests", _ => now).On("POST", "/api/org/silicon-requests", _ => { now = Ask("waiting", "You asked for Heron", "It waits for one of Acme’s owners and admins."); return J.Obj(("id", "sr_1"), ("state", "waiting")); });
        await hub.Asks.Load();
        var w = hub.Org.Wish;
        w.Name = " Heron ";
        Assert.False(w.Ready);
        w.About = "Answers at night.";
        Assert.True(await w.Send());
        Assert.Equal(("Heron", "Answers at night."), (t.Of("/api/org/silicon-requests").Single().Body.S("name"), t.Of("/api/org/silicon-requests").Single().Body.S("about")));
        Assert.Equal("", hub.Org.Wish.Name);
        await Until.True(() => hub.Asks.Items.Count == 1);
        // It waits for somebody else: it is no number of theirs, and no question at the top of a chat.
        Assert.Empty(hub.Asks.Waiting);
        Assert.Empty(hub.Asks.In("c:theo.acme"));
        // Its words speak to who reads them, and are shown as they come.
        Assert.Equal(("You asked for Heron", "It waits for one of Acme’s owners and admins."), (hub.Asks.OfOrg.Single().Title, hub.Asks.OfOrg.Single().Says));
        List<string> told = [];
        hub.Asks.Told += a => told.Add($"{a.Title}. {a.Says}");
        now = Ask("declined", "Ana declined Heron", "They told you: “We have one.”", ("answeredBy", O(("name", "Ana"))), ("reason", "We have one."));
        await hub.Asks.Load();
        await hub.Asks.Load();
        Assert.Equal(["Ana declined Heron. They told you: “We have one.”"], told);
        // What couldn't be sent stays as it was typed.
        t.B.On("POST", "/api/org/silicon-requests", _ => FakeBeetle.Wrong(503, "organizations_unavailable", "Not now."));
        (hub.Org.Wish.Name, hub.Org.Wish.About) = ("Porter", "Carries things.");
        Assert.False(await hub.Org.Wish.Send());
        Assert.Equal(("Porter", "organizations_unavailable"), (hub.Org.Wish.Name, hub.Org.Wish.Problem!.Code));
    }, Mine("member", "ask"));

    [Fact]
    public void A_person_who_asks_is_no_silicon()
    {
        var a = new SiliconAsk(O(("id", "sr_1"), ("state", "waiting"), ("org", "acme"), ("may_answer", true), ("silicon", O(("id", "c:theo.acme"), ("kind", "carbon"), ("name", "Theo"))), ("wish", O(("id", "si:heron.acme"), ("name", "Heron")))));
        Assert.Equal((false, true, true, "Theo would like Acme to have this silicon."), (a.By.IsSilicon, a.Wish.IsSilicon, a.ForMe, a.WhyWords("Acme")));
        // From a Beetle before organizations, or of somebody's own.
        var own = new SiliconAsk(O(("id", "sr_2"), ("state", "waiting"), ("silicon", O(("id", "si:scout"), ("name", "Scout"))), ("wish", O(("id", "si:heron"), ("name", "Heron")))));
        Assert.Equal((true, true, null, "Scout would like to make this silicon for you."), (own.By.IsSilicon, own.ForMe, own.Org, own.WhyWords(null)));
    }

    // ---------- the shared Home ----------

    [Fact]
    public void Rights_to_the_Home_are_given_to_teams_and_people_and_taken_back() => In(async (t, _, hub) =>
    {
        var s = O(("use", "everyone"), ("rights", O(("home", O(("teams", J.Texts(["t-Design"])), ("people", J.Arr()))), ("make", O(("teams", J.Arr()), ("people", J.Arr()))))));
        t.B.On("GET", "/api/org", _ => O(("org", O(("name", "Acme"))), ("settings", s))).On("PATCH", "/api/org/settings", a =>
        {
            s = a.Body.Has("use") ? s.With("use", a.Body["use"]) : s.With("rights", s["rights"].Merge(a.Body["rights"]));
            return O(("settings", s));
        });
        using var x = new OrgSettings(hub);
        await x.Read.Again();
        var (home, make) = (HomeRight.All[0], HomeRight.All[3]);
        Assert.Equal(("everyone", "Who can see the Home?"), (x.Use, home.Asks));
        Assert.Equal(["Design"], x.Of(home).Names(x.Teams, x.Members));
        List<Func<Task>?> backs = [];
        x.Said += (words, back) => { Assert.Equal("Saved.", words); backs.Add(back); };
        var giving = x.Give(make, new([], ["u-bea"]));
        Assert.Equal(["Bea"], x.Of(make).Names(x.Teams, x.Members));
        Assert.Equal(["Design"], x.Of(home).Names(x.Teams, x.Members));
        await giving;
        await backs[0]!();
        Assert.True(x.Of(make).Empty);
        await x.NewAreFor("chosen");
        Assert.Equal("chosen", x.Use);
    });

    [Fact]
    public void The_Home_shows_use_only_to_who_may_see_it()
    {
        var (own, seen) = (new HomeView(O(("ready", true))), new HomeView(O(("ready", true), ("usage", false), ("can", O(("usage", false), ("configure", false))))));
        Assert.Equal((true, true, false, false), (own.Usage, own.Configure, seen.Usage, seen.Configure));
    }

    [Fact]
    public void The_parts_of_settings_go_by_what_somebody_may_do()
    {
        Me Of(J more) => new(O(("member", true), ("account", O(("id", "c:ana.acme")))).Merge(more));
        string[] own = ["general", "notifications", "calls", "storage", "home", "silicons", "widgets", "computer", "account", "privacy", "devices", "updates", "help"];
        Assert.Equal(own, SettingsAt.For(Of(J.Obj())).Select(s => s.Id));
        Assert.Equal(own, SettingsAt.For(null).Select(s => s.Id));
        // A Beetle with terms has three more, for everybody.
        Assert.Equal([.. own[..10], "blocked", "your-data", "rules", .. own[10..]], SettingsAt.For(Of(O(("trust", O(("must", false)))))).Select(s => s.Id));
        var owner = SettingsAt.For(Of(Mine()));
        Assert.Equal(["general", "notifications", "calls", "storage", "org", "org-profile", "org-members", "org-teams", "org-invites", "org-silicons", "org-home", "org-guests", "org-owners", "org-leave", "home", "widgets", "computer", "account", "privacy", "devices", "updates", "help"], owner.Select(s => s.Id));
        Assert.Equal(["Acme"], owner.Where(s => s.Id.StartsWith("org", StringComparison.Ordinal)).Select(s => s.Group).Distinct());
        var member = Of(Mine("member", "ask"));
        Assert.Equal(["org", "org-profile", "org-members", "org-teams", "org-silicons", "org-leave"], SettingsAt.For(member).Select(s => s.Id).Where(i => i.StartsWith("org", StringComparison.Ordinal)));
        Assert.DoesNotContain("home", SettingsAt.For(member).Select(s => s.Id));
        Assert.Equal(("org-home", null), (SettingsAt.Under("home", Of(Mine())), SettingsAt.Under("home", Of(Mine("member", "home")))));
        Assert.Equal(("org-silicons", "silicons"), (SettingsAt.Silicons(member), SettingsAt.Silicons(Of(J.Obj()))));
        Assert.Equal(["org", "org-silicons", "org-home/x", "org"], new[] { "org", "org/silicons", "org/home/x", "org/tomorrow" }.Select(SettingsAt.Of));
        // A guest of somebody's silicon.
        Assert.DoesNotContain("home", SettingsAt.For(new Me(O(("member", false), ("can", O(("home", true)))))).Select(s => s.Id));
    }

    [Fact]
    public void What_may_be_done_with_a_silicon()
    {
        SiliconCan Of(J j) => new SiliconSpec(j).Can;
        Assert.Equal(new(true, true, true, false, true, true), Of(O(("role", "custodian"))));
        Assert.Equal(new(false, false, false, false, false, false), Of(O(("role", "guest"))));
        Assert.Equal(new(true, true, true, true, false, false), Of(O(("role", "custodian"), ("org", O(("org_id", "acme"))), ("can", O(("manage", true), ("log", true), ("files", true), ("who", true), ("guests", false), ("remove", false))))));
    }

    [Fact]
    public void A_silicon_that_is_taken_back_is_gone_and_said() => In((t, _, hub) =>
    {
        t.Lists["c:ana.acme"] = [];
        List<string> taken = [];
        hub.Repo.Taken += i => taken.Add(i.Name);
        hub.Repo.OnFeed(O(("type", "rail"), ("item", Town.Chat("s:pebble.acme", "Pebble"))));
        hub.Repo.OnFeed(O(("type", "rail"), ("item", Town.Chat("c:bo", "Bo"))));
        hub.Repo.OnFeed(O(("type", "rail.gone"), ("key", "s:pebble.acme")));
        hub.Repo.OnFeed(O(("type", "rail.gone"), ("key", "s:pebble.acme")));
        hub.Repo.OnFeed(O(("type", "rail.gone"), ("key", "c:bo")));
        Assert.Equal(["Pebble"], taken);
        Assert.Null(hub.Repo.Item("s:pebble.acme"));
        return Task.CompletedTask;
    });

    [Fact]
    public void A_page_is_drawn_again_only_when_something_on_it_changed() => In(async (t, _, hub) =>
    {
        var name = "Acme";
        t.B.On("GET", "/api/org", _ => O(("org", O(("name", name)))));
        using var page = new OrgRead(hub, new Need("org", "/api/org"));
        var drawn = 0;
        page.Changed += () => drawn++;
        await page.Again();
        await page.Again();
        await page.Again();
        Assert.Equal(1, drawn);
        name = "Acme Works";
        await page.Again();
        t.B.On("GET", "/api/org", _ => FakeBeetle.Wrong(502, "http_502", "Something went wrong at Beetle."));
        await page.Again();
        Assert.Equal((3, true), (drawn, page.Old is not null));
    });

    [Fact]
    public void Who_has_a_right_now_and_why() => In(async (t, _, hub) =>
    {
        t.B.On("GET", "/api/org", O(("settings", O(("use", "everyone"), ("rights", O(("home", O(("teams", J.Arr()), ("people", J.Arr()))), ("configure", O(("teams", J.Texts(["t-Design"])), ("people", J.Arr()))), ("make", O(("teams", J.Arr()), ("people", J.Texts(["u-zoe"]))))))))));
        t.B.On("GET", "/api/org/members", O(("members", J.Arr(Person("bea", "Bea", "member", "Design"), Person("ana", "Ana", "owner"), Person("zoe", "Zoë"), Person("cy", "Cy", "admin"),
            Person("lu", "Lu").With("teams", J.Arr(O(("id", "t-Ops"), ("name", "Ops"), ("admin", true))))))));
        using var x = new OrgSettings(hub);
        await x.Read.Again();
        List<(string, string)> Have(string id) => [.. x.Have(HomeRight.All.First(r => r.Id == id)).Select(h => (h.Who.Name, h.Why))];
        // Who may change the Home sees it too.
        Assert.Equal([("Bea", "Design"), ("Ana", "Owner"), ("Cy", "Admin")], Have("home"));
        Assert.Equal(Have("home"), Have("configure"));
        Assert.Equal([("Ana", "Owner"), ("Zoë", "Chosen"), ("Cy", "Admin"), ("Lu", "Team admin")], Have("make"));
    });

    [Fact]
    public void One_person_more_is_let_use_it() => In(async (t, _, hub) =>
    {
        var use = Use.Only(new(["t-Design"], [])).Json;
        t.B.On("GET", "/api/silicons/pebble.acme/who", _ => Who(use)).On("PUT", "/api/silicons/pebble.acme/who", a => Who(use = a.Body["use"]));
        using var x = new WhoUses(hub, "pebble.acme");
        await x.Read.Again();
        List<string> said = [];
        x.Said += (words, _) => said.Add(words);
        var zoe = x.Members.First(m => m.Name == "Zoë");
        await x.LetUse(zoe);
        Assert.Equal(Use.Only(new(["t-Design"], ["u-zoe"])), new Use(use));
        // For everyone: nothing of it is made smaller.
        use = Use.Everyone.Json;
        await x.Read.Again();
        await x.LetUse(zoe);
        Assert.Equal("everyone", new Use(use).Way);
        Assert.Equal(["Saved.", "Zoë can use pebble.acme already."], said);
        Assert.Single(t.Of("/api/silicons/pebble.acme/who"), a => a.Method == "PUT");
    });

    [Fact]
    public void Where_a_place_in_settings_leads_to_for_somebody()
    {
        Me Of(J more) => new(O(("member", true), ("account", O(("id", "c:ana.acme")))).Merge(more));
        var (alone, owner, member, sees) = (Of(J.Obj()), Of(Mine()), Of(Mine("member", "ask")), Of(Mine("member", "home")));
        // Without an organization everything is as it was.
        Assert.Equal(["home", "silicons", "silicons/scout/apps", "general"], new[] { "home", "silicons", "silicons/scout/apps", "org" }.Select(a => SettingsAt.Lands(a, alone)));
        Assert.Equal("general", SettingsAt.Lands("home", new Me(O(("member", false)))));
        // In one: its silicons in the place of one's own, and a silicon's settings inside of them.
        Assert.Equal(["org-silicons", "silicons/pebble.acme/who"], new[] { "silicons", "silicons/pebble.acme/who" }.Select(a => SettingsAt.Lands(a, member)));
        Assert.Equal(("org-silicons", "silicons"), (SettingsAt.Marked("silicons/pebble.acme/who", member), SettingsAt.Marked("silicons/scout", alone)));
        // The Home stands under its rights, for who has them.
        Assert.Equal(("org-home", "home", "home"), (SettingsAt.Marked("home", owner), SettingsAt.Marked("home", sees), SettingsAt.Marked("home", alone)));
        // What isn't theirs says so, and leads nowhere else.
        Assert.Equal(("home", false, false, true), (SettingsAt.Lands("home", member), SettingsAt.Opens("home", member), SettingsAt.Opens("org-home", member), SettingsAt.Opens("org-home", owner)));
    }

    [Fact]
    public void What_the_list_of_silicons_says_of_each()
    {
        J Of(string name, J use, params (string, J?)[] more) => more.Aggregate(O(("handle", name.ToLowerInvariant() + ".acme"), ("id", $"si:{name.ToLowerInvariant()}.acme"), ("displayName", name), ("use", use), ("stage", "deployed")), (j, x) => j.With(x.Item1, x.Item2));
        var all = OrgSilicon.All(O(("silicons", J.Arr(
            Of("Pebble", Use.Rest.Json, ("description", "Answers."), ("maker", O(("name", "Dev"))), ("guests_count", 2)),
            Of("Atlas", Use.Only(new(["t"], [])).Json, ("for", "Design"), ("guests_count", 1)),
            Of("Ledger", Use.Only(Chosen.Nobody).Json, ("stage", "account"))))));
        Assert.Equal(["Everyone", "Design", "Only owners and admins"], all.Select(s => s.Who("everyone")));
        Assert.Equal("Only owners and admins", all[0].Who("chosen"));
        Assert.Equal(["2 guests · by Dev", "1 guest", ""], all.Select(s => s.From));
        Assert.Equal(["Answers.", "Paused", "Not finished"], [all[0].About("running"), all[1].About("paused"), all[2].About(null)]);
        Assert.Equal("si:atlas.acme", all[1].About("running"));
        var n = new OrgNumbers(O(("people", J.Arr(J.Obj())), ("by_day", J.Arr(O(("sent", 3), ("calls", 1)), O(("sent", 4))))));
        Assert.Equal([(1, "person was here"), (7, "messages to silicons"), (1, "call")], n.Each);
        var org = new MyOrg(Mine()["org"]);
        Assert.Equal(("acme · 7 people · 1 silicon", "You’re an owner, as dev.acme."), (OrgWords.Facts(org, O(("members", 7), ("silicons", 1))), OrgWords.YouAre(org, "c:dev.acme")));
        Assert.Equal(["Ask an owner or admin to let someone in.", "Ask an owner or admin to let someone in: Ana or Cy.", "Ask an owner or admin to let someone in: A, B or 2 more."], new[] { new string[0], ["Ana", "Cy"], ["A", "B", "C", "D"] }.Select(OrgWords.AskToLetIn));
    }

    [Fact]
    public void The_Home_in_two_lines()
    {
        static J Account(string name, double used) => O(("id", name), ("name", name), ("connected", true), ("meters", J.Arr(O(("label", "Weekly"), ("used", used)))));
        J View(params J[] accounts) => O(("ready", true), ("providers", J.Arr(O(("id", "claude"), ("name", "Claude"), ("accounts", J.Arr(accounts))))));
        Assert.Equal(("2 model accounts connected", "Team Max: 12% left of its weekly"), FootSay.InShort(new HomeView(View(Account("Team Max", 0.88), Account("Spare", 0.2)))));
        Assert.Equal("The model accounts its silicons think with.", FootSay.InShort(new HomeView(View(Account("Team Max", 0.88)).With("usage", false))).About);
        Assert.Equal(("Home is offline", "Looking at the Home…"), (FootSay.InShort(new HomeView(View().With("live", false))).Title, FootSay.InShort(null).Title));
    }

    [Fact]
    public void Its_own_people_and_silicons_come_first()
    {
        var org = new MyOrg(Mine()["org"]);
        Assert.Equal([true, true, false, false, false], new[] { "c:bea.acme", "si:pebble.acme", "c:bea", "c:bea.acmeworks", null }.Select(org.Has));
    }
}
