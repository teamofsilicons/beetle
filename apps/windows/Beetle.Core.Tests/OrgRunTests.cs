using Beetle.Core.Org;

namespace Beetle.Core.Tests;

/// <summary>Running an organization: its people and teams, who is let in, who owns it, what was done in it, and leaving.</summary>
public class OrgRunTests
{
    private static J O(params (string, J?)[] f) => J.Obj(f);
    private static J Ids(params string[] ids) => J.Texts(ids);
    private static J Mine(string role = "owner", string may = "home usage configure make invite settings security owners teams", string members = "all", bool manages = false, string[]? runs = null) => O(
        ("space", O(("kind", "organization"), ("name", "Acme"), ("org_id", "acme"))), ("org", O(("org_id", "acme"), ("name", "Acme"), ("role", role), ("manage_admins", manages), ("state", "ok"))),
        ("can", J.Obj(may.Split(' ').Where(w => w.Length > 0).Select(w => KeyValuePair.Create(w, (J)true))).With("members", members).With("activity", role == "member" ? "own" : "all").With("team_admin", Ids(runs ?? []))));
    private static J Person(string id, string name, string role = "member", params string[] teams) => O(("uuid", "u-" + id), ("id", $"c:{id}.acme"), ("handle", id), ("name", name), ("role", role), ("teams", J.Arr(teams.Select(t => O(("id", "t-" + t), ("name", t))))));
    private static readonly J People = O(("all", true), ("members", J.Arr(Person("ana", "Ana", "owner"), Person("dev", "Dev", "owner"), Person("cy", "Cy", "admin", "Ops"), Person("bea", "Bea", "member", "Design"), Person("zoe", "Zoë"))));
    private static J TeamsNow(J? silicons = null) => O(("teams", J.Arr(O(("id", "t-Design"), ("name", "Design"), ("description", "How it looks."), ("members", Ids("u-bea", "u-away")), ("admins", Ids("u-bea")), ("silicons", silicons ?? Ids("pebble.acme")), ("rights", Ids("home"))),
        O(("id", "t-Ops"), ("name", "Ops"), ("admin_team", true), ("members", Ids("u-cy")), ("admins", Ids())))));
    private static J Silicon(string handle, J use, bool manage = true) => O(("handle", handle + ".acme"), ("id", $"si:{handle}.acme"), ("displayName", char.ToUpperInvariant(handle[0]) + handle[1..]), ("use", use), ("can", O(("manage", manage))));
    private static readonly J Silicons = O(("silicons", J.Arr(Silicon("pebble", Use.Only(new(["t-Design"], [])).Json), Silicon("atlas", Use.Everyone.Json), Silicon("ledger", Use.Only(new([], ["u-zoe"])).Json), Silicon("heron", Use.Rest.Json, false))));
    private static readonly J Org = O(("org", O(("org_id", "acme"), ("name", "Acme"), ("made_at", "2027-01-01T10:00:00Z"))), ("admins_manage_teams", true), ("settings", O(("use", "chosen"), ("guests", "admins"), ("rights", O(("home", O(("teams", Ids("t-Design")), ("people", Ids("u-zoe")))), ("usage", O(("teams", Ids()), ("people", Ids()))))))));

    private static void In(Func<Town, Hub, Task> what, J? mine = null) => Town.With(async t =>
    {
        t.More = id => id.Contains('.') ? mine ?? Mine() : J.Null;
        t.B.On("GET", "/api/org/members", People).On("GET", "/api/org/teams", TeamsNow()).On("GET", "/api/org/silicons", Silicons).On("GET", "/api/org", Org).On("GET", "/api/silicon-requests", O(("items", J.Arr())));
        t.Uuids["c:ana.acme"] = "u-ana";
        await what(t, (await Town.In(t.Open(), "c:ana.acme")).Hub);
    });
    private static J Sent(Town t, string method, string path) => t.B.Heard.Last(a => a.Request.Method.Method == method && a.Path == path).Body;

    // ---------- people ----------

    [Fact]
    public void Somebody_is_found_by_their_name_role_and_team()
    {
        var all = Member.All(People);
        var look = new MembersLook();
        Assert.Equal(("5 people", "People you see"), (look.Head(5, 5, true), look.Head(5, 5, false)));
        look.Find = " zoe ";
        Assert.Equal(["Zoë"], look.Of(all).Select(m => m.Name));
        Assert.Equal("1 of 5 people", look.Head(1, 5, true));
        (look.Find, look.Role) = ("", "owner");
        Assert.Equal(["Ana", "Dev"], look.Of(all).Select(m => m.Name));
        (look.Role, look.Team) = ("", "t-Design");
        Assert.Equal(["Bea"], look.Of(all).Select(m => m.Name));
        look.Find = "acme";
        Assert.Equal(["Bea"], look.Of(all).Select(m => m.Name));
    }

    private static J One(string id, string name, string role, string? team, params J[] silicons) => Person(id, name, role, team is null ? [] : [team]).Merge(O(("silicons", J.Arr(silicons)), ("rights", O(("home", "team:t-Design"), ("usage", "person"))), ("may_sign_out", true), ("sign_ins", J.Arr(O(("id", "s1"), ("device", O(("kind", "mac"), ("app", "1.4.0"))), ("since", "2027-01-01T10:00:00Z"), ("here", true))))));
    private static J Uses(string handle, string why) => O(("handle", handle + ".acme"), ("name", handle), ("why", why));

    [Fact]
    public void A_person_is_changed_only_by_who_may_and_a_silicon_is_let_in_and_taken_back() => In(async (t, hub) =>
    {
        var bea = One("bea", "Bea", "member", "Design", Uses("pebble", "team:t-Design"), Uses("ledger", "person"), Uses("heron", "person"));
        t.B.On("GET", "/api/org/members/u-bea", _ => bea).On("PATCH", "/api/org/members/u-bea", a => bea = bea.Merge(a.Body.B("admin") ? O(("role", "admin")) : a.Body))
            .On("PUT", "/api/org/members/u-bea/silicons/*", O(("silicons", J.Arr(Uses("atlas", "everyone"), Uses("ledger", "person"))))).On("DELETE", "/api/org/members/u-bea/silicons/*", O(("silicons", J.Arr(Uses("pebble", "team:t-Design")))));
        using var p = new OnePerson(hub, "u-bea");
        await p.Read.Again();
        Assert.Equal((true, true, true, false), (p.MayRole, p.MayChange, p.MayTeams, p.MayLetManage));
        Assert.Equal(["by the team Design", "let in", "let in"], p.Who.Silicons.Select(s => OrgWords.Because(s.Why, p.Teams)));
        Assert.Equal(("By the team Design", "Given to them", "No"), (OrgWords.RightBy(p.Who.Right(HomeRight.All[0]), p.Teams), OrgWords.RightBy(p.Who.Right(HomeRight.All[1]), p.Teams), OrgWords.RightBy(p.Who.Right(HomeRight.All[2]), p.Teams)));
        Assert.Equal(("Mac", "Here now"), (p.Who.SignIns!.Single().Name, p.Who.SignIns!.Single().About.Split(" · ")[1]));
        // Only what is theirs to give can be taken back, and what comes by a team is changed for the team.
        Assert.Equal([(false, true), (true, false), (false, false)], p.Who.Silicons.Select(s => (p.MayTakeBack(s), p.MayLook(s))));
        Assert.Equal(["atlas.acme"], p.Free.Select(s => s.Handle));
        var back = await p.TakeBack(p.Who.Silicons[1]);
        Assert.Equal(("Bea can’t use ledger any more.", 1), (back.Words, p.Who.Silicons.Count));
        await back.Back!();
        Assert.Contains(p.Who.Silicons, s => s.Handle == "ledger.acme");
        Assert.Equal("Bea can use Atlas now.", (await p.LetUse(["atlas.acme"])).Words);
        // Made an admin: now it is for owners to say whether they manage others.
        Assert.Equal("Bea is an admin now.", (await p.Role(true)).Words);
        Assert.True(p.MayLetManage && p.MayRole);
        Assert.Equal("Bea is bee.acme now.", (await p.Rehandle("bee")).Words);
    });

    [Fact]
    public void Nobody_changes_themself_an_owner_or_who_is_an_admin_by_a_team() => In(async (t, hub) =>
    {
        t.B.On("GET", "/api/org/members/u-dev", One("dev", "Dev", "owner", null)).On("GET", "/api/org/members/u-ana", One("ana", "Ana", "owner", null).With("me", true)).On("GET", "/api/org/members/u-cy", One("cy", "Cy", "admin", "Ops"));
        foreach (var (who, role, run) in new[] { ("u-dev", false, false), ("u-ana", false, false), ("u-cy", false, true) })
        {
            using var p = new OnePerson(hub, who);
            await p.Read.Again();
            Assert.Equal((role, run, false), (p.MayRole, p.MayChange, p.MayLetManage));
        }
    });

    [Theory]
    [InlineData(false, "member", false, true)]
    [InlineData(false, "admin", false, false)]
    [InlineData(true, "admin", true, true)]
    public void An_admin_looks_after_members_and_after_admins_only_with_that_right(bool manages, string role, bool mayRole, bool mayRun) => In(async (t, hub) =>
    {
        t.B.On("GET", "/api/org/members/u-zoe", One("zoe", "Zoë", role, null));
        using var p = new OnePerson(hub, "u-zoe");
        await p.Read.Again();
        Assert.Equal((mayRole, mayRun), (p.MayRole, p.MayChange));
    }, Mine("admin", "settings security teams invite", manages: manages));

    [Fact]
    public void A_sign_in_is_ended_but_not_the_one_in_use() => In(async (t, hub) =>
    {
        var all = SignedInPerson.All(O(("people", J.Arr(Person("ana", "Ana", "owner").Merge(O(("may_sign_out", true), ("items", J.Arr(O(("id", "a"), ("here", true), ("this", true), ("device", O(("kind", "windows")))), O(("id", "b"), ("last_seen", J.Null), ("device", O(("kind", "web"), ("name", "Chrome on Mac")))))))), Person("cy", "Cy").Merge(O(("may_sign_out", false), ("items", J.Arr(O(("id", "c"))))))))));
        Assert.Equal([false, true], all[0].Items.Select(all[0].MayEnd));
        Assert.Equal("This PC", all[0].Items[0].About);
        Assert.False(all[1].MayEnd(all[1].Items[0]));
        Assert.Equal(("Chrome on Mac", "Not here yet"), (all[0].Items[1].Name, all[0].Items[1].About));
        t.B.On("DELETE", "/api/org/members/u-ana/sign-ins/b", O(("ok", true))).On("DELETE", "/api/org/sign-ins", O(("ok", true)));
        Assert.Equal("Ana is signed out there.", (await SignOuts.One(hub, all[0].Who, all[0].Items[1])).Words);
        Assert.Equal("Everybody else is signed out.", (await SignOuts.Everyone(hub)).Words);
    });

    // ---------- teams ----------

    [Fact]
    public void A_team_keeps_who_isnt_seen_and_says_what_it_can_use() => In(async (t, hub) =>
    {
        var design = TeamsNow()["teams"][0];
        t.B.On("PATCH", "/api/org/teams/t-Design", a =>
        {
            foreach (var (k, v) in a.Body.Fields)
                design = k == "add" ? design.With("members", Ids([.. design.Strings("members"), .. v.Strings()])) : k == "remove" ? design.With("members", Ids([.. design.Strings("members").Except(v.Strings())])).With("admins", Ids([.. design.Strings("admins").Except(v.Strings())])) : design.With(k, v);
            return design;
        });
        using var m = new OneTeam(hub, "t-Design");
        await m.Read.Again();
        Assert.Equal((true, true, "Bea"), (m.May, m.MayName, string.Join(", ", m.People.Select(p => p.Name))));
        // "u-away" isn't somebody this person sees: they stay in it.
        await m.Is(["u-zoe"]);
        Assert.Equal("u-zoe", string.Join(' ', Sent(t, "PATCH", "/api/org/teams/t-Design").Strings("add")));
        Assert.Equal("u-bea", string.Join(' ', Sent(t, "PATCH", "/api/org/teams/t-Design").Strings("remove")));
        Assert.Equal(["u-away", "u-zoe"], m.Team!.Members);
        Assert.Same(Did.Nothing, await m.Is(["u-zoe"]));
        await m.LooksAfter(m.People[0], true);
        // Taken out and put back, they look after it again.
        var did = await m.TakeOut(m.People[0]);
        Assert.Empty(m.People);
        await did.Back!();
        Assert.Equal(("u-away u-zoe", "u-zoe"), (string.Join(' ', m.Team!.Members), string.Join(' ', m.Team.Admins)));

        Assert.Equal(["Pebble"], m.Its.Select(s => s.Name));
        Assert.Equal(["Pebble"], m.Alone);
        Assert.Equal([false, true, false], m.Mine.Select(m.ForAll));
        Assert.Contains("Pebble is only for this team. After this, only owners and admins can use it.", OrgWords.DeleteTeam("Design", "Acme", m.Alone).Text);
        // Another silicon: what was chosen for it besides stays, also what somebody chose a moment ago.
        t.B.On("GET", "/api/silicons/ledger.acme/who", O(("use", Use.Only(new([], ["u-zoe", "u-cy"])).Json))).On("GET", "/api/silicons/pebble.acme/who", O(("use", Use.Only(new(["t-Design"], [])).Json))).On("PUT", "/api/silicons/*", a => O(("use", a.Body["use"])));
        await m.CanUse(["ledger.acme"]);
        Assert.Equal(Use.Only(new(["t-Design"], ["u-zoe", "u-cy"])), new Use(Sent(t, "PUT", "/api/silicons/ledger.acme/who")["use"]));
        Assert.Equal(Use.Only(Chosen.Nobody), new Use(Sent(t, "PUT", "/api/silicons/pebble.acme/who")["use"]));
        Assert.DoesNotContain(t.B.Heard, a => a.Path == "/api/silicons/atlas.acme/who");
    });

    [Fact]
    public void A_right_of_a_team_leaves_single_people_theirs() => In(async (t, hub) =>
    {
        t.B.On("PATCH", "/api/org/settings", a => O(("settings", Org["settings"].With("rights", Org["settings"]["rights"].Merge(a.Body["rights"])))));
        using var m = new OneTeam(hub, "t-Design");
        await m.Read.Again();
        Assert.Equal((true, true, false), (m.Rights, m.Has(HomeRight.All[0]), m.Has(HomeRight.All[1])));
        await m.Give(HomeRight.All[0], false);
        Assert.Equal(Chosen.Nobody with { People = ["u-zoe"] }, new Chosen(Sent(t, "PATCH", "/api/org/settings")["rights"]["home"]));
        Assert.False(m.Has(HomeRight.All[0]));
        await m.Give(HomeRight.All[1], true);
        Assert.True(m.Has(HomeRight.All[1]));
    });

    [Theory]
    [InlineData("member", true, false)]
    [InlineData("admin", true, true)]
    public void Who_looks_after_a_team_changes_who_is_in_it_and_nothing_else(string role, bool may, bool name) => In(async (t, hub) =>
    {
        using var m = new OneTeam(hub, "t-Design");
        await m.Read.Again();
        Assert.Equal((may, name), (m.May, m.MayName));
        // Owners can keep teams to themselves.
        t.B.On("GET", "/api/org", Org.With("admins_manage_teams", false));
        await m.Read.Again();
        Assert.False(m.MayName);
        using var gone = new OneTeam(hub, "t-None");
        await gone.Read.Again();
        Assert.Null(gone.Team);
    }, role == "admin" ? Mine("admin", "settings teams", runs: ["t-Design"]) : Mine("member", "", "some", runs: ["t-Design"]));

    // ---------- who is let in ----------

    [Fact]
    public void Who_asks_is_answered_and_links_say_what_they_give_and_why_they_are_over() => In(async (t, hub) =>
    {
        J Link(string id, string state, string? why, string by, string? team = null) => O(("id", id), ("url", "https://beetle.test/#/org/join/" + id), ("teams", J.Arr(team is null ? [] : [O(("id", "t-" + team), ("name", team))])), ("by", O(("uuid", "u-" + by), ("name", by))), ("used", 3), ("max", 10), ("ends_at", J.Null), ("state", state), ("why", why));
        var joined = true;
        t.B.On("GET", "/api/org/invites", O(("asked", J.Arr(O(("id", "a1"), ("who", O(("id", "c:noor"), ("name", "Noor"))), ("handle", "noor"), ("teams", J.Arr(O(("id", "t-Design"), ("name", "Design")))), ("note", "Hi")))),
            ("invites", J.Arr(O(("id", "i1"), ("to", "lee@example.com"), ("handle", "lee"), ("org_id", "acme"), ("status", "pending"), ("ends_at", "2027-01-15T12:00:00Z"), ("by", O(("name", "Ana")))), O(("id", "i2"), ("to", "c:kim"), ("handle", "kim"), ("org_id", "acme"), ("status", "declined")), O(("id", "i3"), ("status", "cancelled")), O(("id", "i4"), ("status", "accepted")))),
            ("links", J.Arr(Link("l1", "on", null, "ana", "Design"), Link("l2", "by_hand", "maker_signed_out", "cy"), Link("l3", "over", "used_up", "ana"), Link("l4", "off", "maker", "cy")))))
            .On("POST", "/api/org/asked/a1", _ => O(("ok", true), ("joined", joined))).On("PATCH", "/api/org/links/l2", a => Link("l5", "on", null, "ana"));
        using var m = new LettingIn(hub);
        await m.Read.Again();
        Assert.Equal("wants to be noor.acme · Design", OrgWords.Wants(m.Asked.Single(), "acme"));
        Assert.Equal(["lee.acme · by Ana · until 15 Jan", "kim.acme · They said no."], m.Invites.Select(OrgWords.About));
        Assert.Equal(("l1 l2", "l3 l4"), (string.Join(' ', m.Live.Select(l => l.Id)), string.Join(' ', m.Over.Select(l => l.Id))));
        Assert.Equal(("Acme and Design", "Used 3 of 10 · Doesn’t end · by ana"), (m.Gives(m.Live[0]).Replace(", ", " and "), m.About(m.Live[0], DateTimeOffset.UtcNow)));
        Assert.Equal(["Used by as many as it was for · by ana", "Off: who made it can’t invite any more · by cy"], m.Over.Select(l => m.About(l, DateTimeOffset.UtcNow)));
        // An admin team is never given by a link.
        Assert.Equal(["Design"], m.Teams.Select(x => x.Name));
        Assert.Equal("Noor is in Acme.", (await m.Answer(m.Asked[0], true)).Words);
        joined = false;
        Assert.Equal("Noor isn’t signed in right now. An invitation waits for them.", (await m.Answer(m.Asked[0], true)).Words);
        Assert.Equal("Noor wasn’t let in.", (await m.Answer(m.Asked[0], false)).Words);
        Assert.Equal("l5", (await m.Renew(m.Live[1])).Id);
    });

    [Fact]
    public void Who_looks_after_a_team_changes_only_their_own_links_and_puts_people_only_there() => In(async (t, hub) =>
    {
        t.B.On("GET", "/api/org/invites", O(("links", J.Arr(O(("id", "mine"), ("by", O(("uuid", "u-ana")))), O(("id", "theirs"), ("by", O(("uuid", "u-cy"))))))));
        using var m = new LettingIn(hub);
        await m.Read.Again();
        Assert.Equal([true, false], m.Live.Select(m.May));
        Assert.Equal((true, 0), (m.NeedsTeam, m.Teams.Count));
    }, Mine("member", "invite", "some", runs: ["t-Other"]));

    // ---------- owners ----------

    private static J Owner(string id, string name) => Person(id, name, "owner");
    [Fact]
    public void Ownership_is_offered_and_an_owner_is_voted_on() => In(async (t, hub) =>
    {
        J Who(string id, string name) => O(("uuid", "u-" + id), ("id", $"c:{id}.acme"), ("name", name));
        var now = O(("owners", J.Arr(Owner("ana", "Ana"), Owner("dev", "Dev"), Owner("cy", "Cy"))), ("offers", J.Arr(O(("id", "o1"), ("to", Who("zoe", "Zoë")), ("by", Who("dev", "Dev")), ("at", "2027-01-02T10:00:00Z")))), ("votes", J.Arr()));
        t.B.On("GET", "/api/org/owners", _ => now).On("POST", "/api/org/owners", a => now = a.Body.S("do") == "vote" ? now.With("votes", J.Arr(O(("id", "v1"), ("about", Who("dev", "Dev")), ("by", Who("ana", "Ana")), ("yes", Ids("u-ana")), ("needed", 2), ("of", 2), ("also_remove", a.Body["also_remove"]), ("ends_at", "2027-01-09T12:00:00Z"), ("mine", true)))) : now);
        using var m = new Owners(hub);
        await m.Read.Again();
        // Nobody who owns it already, and nobody who was asked already.
        Assert.Equal(["Bea"], m.Others.Select(x => x.Name));
        Assert.Equal("Dev asked 2 Jan. Nothing changes until they say yes.", OrgWords.OfferWaits(m.Offers[0]));
        var (title, text, _) = OrgWords.AskVote("Dev", m.But(m.All[1]), new(2027, 1, 2, 12, 0, 0, TimeZoneInfo.Local.GetUtcOffset(new DateTime(2027, 1, 2))));
        Assert.Equal(("Ask the owners to remove Dev as an owner?", "They vote until Saturday 9 January, and 2 of 2 have to say yes, you among them. Nothing changes before that."), (title, text));
        Assert.Equal("Remove Dev as an owner?", OrgWords.AskVote("Dev", 1, DateTimeOffset.Now).Title);
        Assert.Equal("The owners were asked.", (await m.Ask(m.All[1], true)).Words);
        Assert.True(Sent(t, "POST", "/api/org/owners").B("also_remove"));
        var v = m.Votes.Single();
        Assert.Equal("yes", m.Said(v));
        Assert.Equal(("A vote about Dev", "You asked to remove Dev as an owner, and from Acme. 1 of 2 said yes, 2 have to. It ends on Saturday 9 January."), OrgWords.VoteOn(v, "u-ana", "Acme"));
        Assert.Equal(("A vote about your ownership", "Ana asked the owners to end your ownership of Acme. They vote until Saturday 9 January. Until then nothing changes."), OrgWords.VoteOn(v, "u-dev", "Acme"));
    });

    [Fact]
    public void Who_is_offered_ownership_has_its_page_until_they_answered() => In(async (t, hub) =>
    {
        var offers = J.Arr(O(("id", "o1"), ("by", O(("name", "Dev"))), ("mine", true)));
        t.B.On("GET", "/api/org/owners", _ => O(("owners", J.Arr()), ("offers", offers)));
        Assert.False(SettingsAt.Has("org-owners", hub.Repo.Me));
        // (Told of it a moment ago: the page opens and asks.)
        Assert.True(SettingsAt.Opens("org-owners", hub.Repo.Me));
        await hub.Org.Read("/api/org/owners");
        Assert.True(SettingsAt.Has("org-owners", hub.Repo.Me));
        await hub.Repo.Load();
        Assert.True(hub.Repo.Me!.Offered);
        offers = J.Arr();
        await hub.Org.Read("/api/org/owners");
        Assert.False(SettingsAt.Has("org-owners", hub.Repo.Me));
    }, Mine("member", "", "some"));

    // ---------- what was done ----------

    [Fact]
    public void Activity_says_when_and_how_much_and_asks_for_what_is_chosen() => In(async (t, hub) =>
    {
        J Day(int ago, int sent, int calls = 0) => O(("day", DateTime.UtcNow.AddDays(-ago).ToString("yyyy-MM-dd")), ("sent", sent), ("calls", calls), ("seconds", calls * 300));
        List<string> asked = [];
        t.B.On("GET", "/api/org/activity*", a => { asked.Add(a.Path); return O(("people", J.Arr(O(("uuid", "u-bea"), ("id", "c:bea.acme"), ("name", "Bea"), ("last_seen", "2026-12-01T10:00:00Z"), ("days", 2), ("sent", 1), ("calls", 1), ("seconds", 30), ("devices", Ids("windows", "iphone"))), O(("uuid", "u-left"), ("id", "c:kai.acme"), ("name", "Kai"), ("last_seen", "2027-01-01T10:00:00Z"), ("days", 1), ("sent", 9)))), ("by_day", J.Arr(Day(2, 4), Day(1, 0), Day(0, 6, 2)))); })
            .On("GET", "/api/org/log*", a => { asked.Add(a.Path); return a.Path.Contains("before=", StringComparison.Ordinal) ? O(("items", J.Arr(O(("id", "3"), ("at", "2026-12-20T10:00:00Z"), ("text", "Old")))), ("before", J.Null)) : O(("items", J.Arr(O(("id", "1"), ("at", "2027-01-02T12:00:00Z"), ("text", "New")), O(("id", "2"), ("at", "2027-01-02T11:00:00Z"), ("text", "Less new")))), ("before", "x/1"), ("missing", "organizations")); });
        using var m = new Activity(hub);
        await m.Read.Again();
        Assert.Equal(["Kai", "Bea"], m.People.Select(p => p.Who.Name));
        Assert.Equal(("Not in Acme any more", "Windows computer, iPhone", "1 message", "1 call, under a minute"), (m.Here(m.People[0]), string.Join(", ", m.People[1].Devices), m.People[1].Much.Messages, m.People[1].Much.CallsSaid));
        Assert.Equal([4, 0, 6], m.Bars.Select(b => b.Sent));
        Assert.Equal("6 messages, 2 calls, 10 min", m.Bars[^1].Says);
        Assert.True(m.Missing && m.HasMore);
        Assert.Equal([2], m.ByDay.Select(d => d.Items.Count));
        await m.ShowMore();
        Assert.Equal(["New", "Less new", "Old"], m.Log.Select(e => e.Text));
        Assert.False(m.HasMore);
        asked.Clear();
        await m.In("t-Design");
        Assert.Equal((2, "/api/org/log.csv?team=t-Design"), (asked.Count(a => a.Contains("team=t-Design", StringComparison.Ordinal)), m.Csv));
        await m.Far(90);
        Assert.Contains(asked, a => a.Contains("from=" + DateTime.UtcNow.AddDays(-89).ToString("yyyy-MM-dd"), StringComparison.Ordinal));
        // One's own page asks for oneself alone, whatever was chosen for the others.
        asked.Clear();
        using var own = new Activity(hub, own: true);
        await own.Read.Again();
        Assert.All(asked, a => Assert.Contains("person=u-ana", a));
        Assert.Equal(2, asked.Count);
        Assert.Contains(asked, a => a.Contains("/log", StringComparison.Ordinal));
    });

    [Fact]
    public void Many_days_are_shown_by_the_week()
    {
        var bars = DayBar.All(O(("by_day", J.Arr(Enumerable.Range(0, 90).Select(i => O(("day", new DateOnly(2026, 10, 1).AddDays(i).ToString("yyyy-MM-dd")), ("sent", 1)))))));
        Assert.Equal((13, 90, 6, 7), (bars.Count, bars.Sum(b => b.Sent), bars[0].Sent, bars[^1].Sent));
        Assert.Equal("1 Oct to 6 Oct", bars[0].Named);
    }

    // ---------- its name, and the way out ----------

    [Fact]
    public void A_name_is_saved_when_it_is_another_one() => In(async (t, hub) =>
    {
        t.B.On("PATCH", "/api/org", a => Org.With("org", Org["org"].Merge(a.Body)));
        using var m = new Profile(hub);
        await m.Read.Again();
        Assert.Same(Did.Nothing, await m.Call(" Acme "));
        Assert.Same(Did.Nothing, await m.Call("  "));
        await m.Call(" Acme Inc. ");
        Assert.Equal(("Acme Inc.", "acme"), (m.Space.Name, m.Space.OrgId));
    });

    [Fact]
    public void Leaving_ends_the_account_here_and_nothing_else() => Town.With(async t =>
    {
        t.More = id => id.Contains('.') ? Mine("member", "") : J.Null;
        var all = t.Open();
        var ana = (await Town.In(all, "c:ana")).Hub;
        var work = (await Town.In(all, "c:ana.acme")).Hub;
        List<Gone> over = [];
        all.Over += over.Add;
        var no = true;
        // That the sign-in is over comes on the stream too, before the answer: it is said once.
        t.B.On("POST", "/api/org/leave", _ =>
        {
            if (no) return FakeBeetle.Wrong(409, "last_owner", "Acme needs an owner.");
            work.Repo.OnFeed(O(("type", "account.gone"), ("for", "c:ana.acme"), ("why", "left")));
            return O(("ok", true));
        });
        await Assert.ThrowsAsync<ApiError>(() => all.LeaveOrg(work, "ana"));
        Assert.Equal((2, 0), (all.All.Count, over.Count));
        no = false;
        await all.LeaveOrg(work, " ana ");
        Assert.Equal("ana", Sent(t, "POST", "/api/org/leave").S("handle"));
        Assert.Same(ana, all.All.Single());
        Assert.Equal(("left", true), (over.Single().Why, over[0].Out));
        Assert.Same(ana, all.Now);
    });

    [Theory]
    [InlineData("ana.acme", true)]
    [InlineData(" C:Ana.acme ", true)]
    [InlineData("ana", true)]
    [InlineData("an", false)]
    [InlineData("", false)]
    [InlineData("c:", false)]
    public void Who_leaves_types_their_own_handle(string typed, bool ok) => Assert.Equal(ok, OrgWords.Typed(typed, "ana.acme"));

    [Fact]
    public void Each_sees_the_sections_they_can_use()
    {
        static string For(J mine) => string.Join(' ', SettingsAt.For(new Me(mine.With("account", O(("id", "c:ana.acme"))).With("member", true))).Select(s => s.Id));
        Assert.Equal("general notifications calls storage org org-profile org-members org-teams org-invites org-silicons org-home org-guests org-activity org-security org-owners org-leave home widgets computer account privacy devices updates help", For(Mine()));
        Assert.Equal("general notifications calls storage org org-profile org-members org-teams org-silicons org-leave widgets computer account privacy devices updates help", For(Mine("member", "", "some")));
        var own = SettingsAt.For(new Me(O(("account", O(("id", "c:ana"))), ("member", true)))).Select(s => s.Id).ToList();
        Assert.DoesNotContain(own, s => s.StartsWith("org", StringComparison.Ordinal));
        // The search finds what is theirs, and nothing that would say "only owners and admins can see this".
        string[] Finds(string q, J mine) => [.. SettingsFind.Find(q, SettingsFind.OfOrg(new Me(mine.With("account", O(("id", "c:ana.acme"))).With("member", true)))).Select(x => x.Title)];
        Assert.Equal(["Sign everyone out"], Finds("stolen", Mine()));
        Assert.Empty(Finds("stolen", Mine("admin", "settings security")));
        Assert.Equal(["Leave Acme"], Finds("quit", Mine("member", "", "some")));
        Assert.Empty(Finds("qr", Mine("member", "", "some")));
        Assert.Empty(SettingsFind.OfOrg(new Me(O(("account", O(("id", "c:ana")))))));
        Assert.Equal(("org-members/u-1", "org-activity/u-1", "org-teams/t1"), (SettingsAt.Of("org/members/u-1"), SettingsAt.Of("org/activity/u-1"), SettingsAt.Of("org/teams/t1")));
    }
}
