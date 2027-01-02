using Beetle.Core.Org;

namespace Beetle.Core.Tests;

/// <summary>The first time in Beetle, and how one comes into an organization: made, joined by a link or an invitation, and filled with people.</summary>
public class OrgStartTests
{
    private static readonly TimeSpan Soon = TimeSpan.FromMilliseconds(20);

    // ---------- ids ----------

    [Fact]
    public void An_id_comes_from_a_name_and_keeps_to_the_rule()
    {
        Assert.Equal(["acme", "cafe-olé".Replace("é", "e"), "the-acme-works", "", "a-b_c"], new[] { "Acme", "Café Olé", "  The Acme Works! ", "…", "A b_c" }.Select(OrgId.Slug));
        Assert.Equal(30, OrgId.Slug(new string('x', 80)).Length);
        Assert.Equal([false, true, true, false, false], new[] { "ab", "abc", "a_b-9", "Acme", "a.b" }.Select(OrgId.Valid));
        Assert.Equal(("bea", "a-b", "acme"), (OrgId.Clean("c:bea"), OrgId.Clean("a b"), OrgId.Clean("Acme!")));
        Assert.Equal(("bea", "bea-kim", "bea"), (OrgId.HandleFrom("c:bea"), OrgId.HandleFrom("bea-kim@example.com"), OrgId.HandleFrom("bea.k@example.com")));
        Assert.Equal(["a@example.com", "b@example.com", "c:kim"], OrgId.Everybody("A <a@example.com>; b@example.com, c:kim"));
        Assert.Equal([true, true, false, false], new[] { "a@example.com", "c:bea", "a b", "@" }.Select(OrgId.IsWho));
    }

    [Fact]
    public void An_invitations_address_opens_its_page_whoever_it_was_copied_from()
    {
        Assert.Equal("org/join/abcdef123", OrgWords.PageIn(" https://beetle.test/#/org/join/abcdef123 "));
        Assert.Equal("org/invite/abcdef123", OrgWords.PageIn("https://beetle.test/@bea.acme/#/org/invite/abcdef123"));
        Assert.Equal("invite/abcdef123", OrgWords.PageIn("http://127.0.0.1:1/#/invite/abcdef123"));
        Assert.Null(OrgWords.PageIn("https://beetle.test/#/s/scout"));
        Assert.Null(OrgWords.PageIn(null));
    }

    [Fact]
    public void An_id_is_asked_about_after_the_last_key_and_an_older_answer_is_dropped() => Pump.Run(async () =>
    {
        List<string> asked = [];
        var late = new TaskCompletionSource<J>();
        var id = new IdAsk(v =>
        {
            asked.Add(v);
            return v switch { "slow" => late.Task, "acme" => Task.FromResult(J.Obj(("available", false), ("why", "acme is taken."), ("ideas", J.Texts(["acme-hq"])))), "gone" => Task.FromException<J>(ApiError.Unreachable()), _ => Task.FromResult(J.Obj(("available", true))) };
        }, "For good.", Soon);
        Assert.Equal((false, "For good."), (id.Ok, id.Says));
        id.Type("ac");
        Assert.Equal((false, Tone.Plain, OrgId.Rule), (id.Ok, id.Tone, id.Says));
        id.Type("acm");
        id.Type("Acme");
        Assert.Equal((false, "Checking…"), (id.Ok, id.Says));
        await Until.True(() => id.Tone == Tone.Bad);
        Assert.Equal((false, "acme is taken.", "acme-hq"), (id.Ok, id.Says, id.Ideas.Single()));
        Assert.Equal(["acme"], asked);
        id.Pick("acme-hq");
        await Until.True(() => id.Ok);
        Assert.Equal((Tone.Good, "acme-hq is free. For good."), (id.Tone, id.Says));
        // The answer about what stood there before comes late.
        id.Type("slow");
        await Until.True(() => asked.Contains("slow"));
        id.Type("other");
        await Until.True(() => id.Ok);
        late.SetResult(J.Obj(("available", false)));
        await Task.Delay(30);
        Assert.Equal((true, "other is free. For good."), (id.Ok, id.Says));
        id.Type("gone");
        await Until.True(() => id.Missed);
        Assert.Equal((false, "Couldn’t check."), (id.Ok, id.Says));
    });

    // ---------- how one uses Beetle ----------

    [Fact]
    public void Who_is_new_is_asked_once_and_an_organization_needs_no_individual_Beetle() => Town.With(async t =>
    {
        var start = "choose";
        t.More = id => J.Obj(("start", id == "c:ana" ? start : J.Null));
        t.B.On("POST", "/api/me/start", a => { start = ""; return J.Obj(("start", J.Null), ("space", J.Obj(("kind", "individual"), ("name", "Individual")))); });
        var a = t.Open();
        var ana = (await Town.In(a, "c:ana")).Hub;
        Assert.Equal(("choose", false), (ana.Repo.Me!.Start, ana.Repo.Chosen));
        // An organization beside it: the individual sign-in is no row, and makes organizations all the same.
        var work = (await Town.In(a, "c:ana.acme")).Hub;
        Assert.Equal([work], a.Rows);
        Assert.False(a.Several);
        Assert.Same(ana, a.Individual);
        Assert.True(a.HasOrgs);
        await ana.Repo.Begin("individual");
        Assert.Equal((null, true, "ana"), (ana.Repo.Me!.Start, ana.Repo.Chosen, ana.Repo.Me.Account!.Name));
        Assert.Equal([ana, work], a.Rows);
    });

    // ---------- making one ----------

    private static J Made => J.Obj(("org", J.Obj(("org_id", "acme"), ("name", "Acme"), ("logo_url", "https://beetle.test/l"))), ("work_account", J.Obj(("id", "c:ana.acme"), ("uuid", "u-1"))), ("next", "/auth/start?add=1"));

    [Fact]
    public void An_organization_is_made_in_three_steps_and_only_once() => Town.With(async t =>
    {
        var tries = 0;
        List<J> sent = [];
        t.B.On("GET", "/api/orgs/available", J.Obj(("available", true)))
            .On("POST", "/api/orgs", a =>
            {
                Assert.Equal("c:ana", t.By(a));
                sent.Add(a.Body);
                return ++tries switch { 1 => FakeBeetle.Wrong(409, "org_taken", "acme is taken.", "Choose another."), 2 => FakeBeetle.Wrong(503, "organizations_unavailable", "Silicon Organizations isn’t answering.", "Try again."), _ => Made };
            })
            .On("GET", "/api/orgs/making", J.Obj(("state", "none")));
        var a = t.Open();
        await Town.In(a, "c:ana");
        await Town.In(a, "c:ana.globex");
        // Whichever is in use, the individual one makes it.
        var m = new MakeOrg(a, Soon);
        m.Start();
        Assert.Equal((MakeOrg.At.Details, "ana"), (m.Now, m.Handle.Value));
        m.Called("Acme");
        Assert.False(m.Ok);
        await Until.True(() => m.Ok);
        Assert.Equal("ana.acme", m.You);
        m.Next();
        Assert.Equal(MakeOrg.At.Look, m.Now);
        // Taken meanwhile: back to the field, with why.
        await m.Make();
        Assert.Equal((MakeOrg.At.Details, "acme is taken. Choose another.", false), (m.Now, m.Id.Says, m.Ok));
        m.Id.Type("acme");
        await Until.True(() => m.Ok);
        m.Next();
        await m.Make();
        Assert.Equal((MakeOrg.At.Look, "organizations_unavailable"), (m.Now, m.Problem?.Code));
        // No answer came, so it may have been made: it is asked for with the same key. One that was refused was another one.
        var again = new MakeOrg(a, Soon);
        again.Start();
        Assert.Equal((MakeOrg.At.Details, "Acme", m.Key), (again.Now, again.Name, again.Key));
        await Until.True(() => again.Ok);
        again.Next();
        await again.Make();
        Assert.Equal((MakeOrg.At.Ready, "c:ana.acme"), (again.Now, again.Account));
        Assert.NotEqual(sent[0].S("key"), sent[1].S("key"));
        Assert.Equal(sent[1].S("key"), sent[2].S("key"));
        Assert.Equal(("Acme", "acme", "ana"), (sent[2].S("name"), sent[2].S("org_id"), sent[2].S("handle")));
        // Beetle is closed before it was opened: it is still ready.
        var later = new MakeOrg(a, Soon);
        later.Start();
        Assert.Equal((MakeOrg.At.Ready, "c:ana.acme", "Acme"), (later.Now, later.Account, later.Name));
        later.Done();
        var next = new MakeOrg(a, Soon);
        next.Start();
        Assert.Equal((MakeOrg.At.Details, ""), (next.Now, next.Name));
        Assert.NotEqual(later.Key, next.Key);
    });

    [Fact]
    public void One_that_was_being_made_is_asked_about_first() => Town.With(async t =>
    {
        t.B.On("GET", "/api/orgs/available", J.Obj(("available", true))).On("GET", "/api/orgs/making", Made.With("state", "complete"));
        var a = t.Open();
        var ana = (await Town.In(a, "c:ana")).Hub;
        ana.Prefs["org_making"] = J.Obj(("key", "org-1"), ("name", "Acme"), ("org_id", "acme"), ("handle", "ana"), ("state", "making"));
        var m = new MakeOrg(a, Soon);
        m.Start();
        Assert.Equal(MakeOrg.At.Making, m.Now);
        await Until.True(() => m.Now == MakeOrg.At.Ready);
        Assert.Empty(t.Of("/api/orgs"));
        Assert.Contains(t.B.Heard, h => h.Path == "/api/orgs/making?key=org-1");
    });

    [Fact]
    public void Without_an_individual_account_here_it_says_so() => Town.With(async t =>
    {
        var a = t.Open();
        await Town.In(a, "c:ana.acme");
        var m = new MakeOrg(a, Soon);
        m.Start();
        Assert.Equal(MakeOrg.At.Own, m.Now);
        var j = new JoinOrg(a, null, "i1", Soon);
        await j.Read();
        Assert.Equal(JoinOrg.At.Own, j.Now);
    });

    // ---------- joining one ----------

    private static J Link(string state, bool ask = false) => J.Obj(("org", J.Obj(("org_id", "acme"), ("name", "Acme"))), ("by", J.Obj(("name", "Dev"))), ("teams", J.Texts(["Design"])), ("ask", ask), ("me", J.Obj(("id", "c:bea"), ("state", state), ("handle", "bea"))));

    [Fact]
    public void A_link_lets_somebody_in_with_a_handle_of_their_own() => Town.With(async t =>
    {
        var taken = true;
        t.B.On("GET", "/api/org-links/tok/handle*", a => J.Obj(("available", !a.Path.EndsWith("bea", StringComparison.Ordinal))))
            .On("GET", "/api/org-links/tok", Link("new"))
            .On("POST", "/api/org-links/tok/join", a => { if (taken) { taken = false; return FakeBeetle.Wrong(409, "handle_taken", "bea-k is taken."); } return J.Obj(("state", "in"), ("org", J.Obj(("org_id", "acme"), ("name", "Acme"))), ("work_account", J.Obj(("id", "c:bea-kim.acme")))); });
        var a = t.Open();
        await Town.In(a, "c:bea");
        var j = new JoinOrg(a, "tok", null, Soon);
        await j.Read();
        Assert.Equal((JoinOrg.At.Open, "Acme", "Dev invited you to Design"), (j.Now, j.Org!.Name, OrgWords.From(j.By, j.Teams)));
        await Until.True(() => j.Handle.Tone == Tone.Bad);
        j.Handle.Type("bea-k");
        await Until.True(() => j.Handle.Ok);
        await j.Join();
        Assert.Equal((JoinOrg.At.Open, "bea-k is taken."), (j.Now, j.Handle.Says));
        j.Handle.Type("bea-kim");
        await Until.True(() => j.Handle.Ok);
        await j.Join();
        Assert.Equal((JoinOrg.At.In, "c:bea-kim.acme"), (j.Now, j.Account));
    });

    [Fact]
    public void A_link_that_asks_first_waits_and_can_be_taken_back() => Town.With(async t =>
    {
        t.B.On("GET", "/api/org-links/tok", Link("new", true)).On("GET", "/api/org-links/tok/handle*", J.Obj(("available", true)))
            .On("POST", "/api/org-links/tok/join", J.Obj(("state", "asked"))).On("DELETE", "/api/org-links/tok/join", J.Obj(("ok", true)));
        var a = t.Open();
        await Town.In(a, "c:bea");
        var j = new JoinOrg(a, "tok", null, Soon);
        await j.Read();
        await Until.True(() => j.Handle.Ok);
        Assert.True(j.Asks);
        await j.Join(" I design. ");
        Assert.Equal(JoinOrg.At.Asked, j.Now);
        Assert.Equal(("bea", "I design."), (t.Of("/api/org-links/tok/join").Single().Body.S("handle"), t.Of("/api/org-links/tok/join").Single().Body.S("note")));
        await j.No();
        Assert.Equal(["POST", "DELETE"], t.Of("/api/org-links/tok/join").Select(h => h.Method));
    });

    /// <summary>Whoever waits on the page hears the answer there: a no, or an invitation that came of it. Nothing is made of an answer that doesn't come.</summary>
    [Theory, InlineData("no"), InlineData("yes"), InlineData("back")]
    public void Who_waits_to_be_let_in_hears_the_answer_on_the_page(string what) => Town.With(async t =>
    {
        var (state, away) = ("asked", false);
        t.B.On("GET", "/api/org-links/tok", _ => away ? FakeBeetle.Wrong(503, "busy", "Not now.") : Link(state, true));
        var a = t.Open();
        await Town.In(a, "c:bea");
        using var j = new JoinOrg(a, "tok", null, Soon, Soon);
        await j.Read();
        Assert.Equal(JoinOrg.At.Asked, j.Now);
        away = true;
        var had = t.Of("/api/org-links/tok").Count();
        await Until.True(() => t.Of("/api/org-links/tok").Count() > had + 1);
        Assert.Equal(JoinOrg.At.Asked, j.Now);
        if (what == "yes") t.Device = J.Obj(("accounts", J.Arr()), ("invites", J.Arr([J.Obj(("id", "i9"), ("org_id", "acme"), ("org_name", "Acme"), ("handle", "bea"), ("teams", J.Arr()))])));
        (state, away) = (what == "no" ? "no" : "new", false);
        await Until.True(() => j.Now is not (JoinOrg.At.Asked or JoinOrg.At.Opening));
        Assert.Equal((what switch { "yes" => JoinOrg.At.LetIn, "no" => JoinOrg.At.No, _ => JoinOrg.At.Open }, what == "yes" ? "i9" : null), (j.Now, j.Invite));
        if (what != "no") return;
        // It is there at the link as well for who comes later, until they close it.
        using var later = new JoinOrg(a, "tok", null, Soon, Soon);
        await later.Read();
        Assert.Equal(JoinOrg.At.No, later.Now);
        t.B.On("DELETE", "/api/org-links/tok/join", J.Obj(("ok", true)));
        await later.No();
        Assert.Equal("DELETE", t.Of("/api/org-links/tok/join").Single().Method);
    });

    // ---------- a guest of one silicon ----------

    private static J ToTalk(string? state, string? role = null, bool org = true, bool ask = false) => J.Obj(("valid", true), ("silicon", J.Obj(("id", "si:pebble.acme"), ("handle", "pebble.acme"), ("name", "Pebble"), ("description", "Answers."))), ("by", J.Obj(("id", "c:dev.acme"), ("name", "Dev"))),
        ("me", J.Obj(("id", "c:bea"), ("role", role), ("state", state))), ("org", org ? J.Obj(("name", "Acme")) : J.Null), ("ask", ask ? true : null));

    [Fact]
    public void A_guest_is_let_in_to_one_silicon_and_stays_who_they_are() => Town.With(async t =>
    {
        t.B.On("GET", "/api/invites/tok", ToTalk("new")).On("POST", "/api/invites/tok/accept", a => { t.Lists["c:bea"] = [Town.Chat("s:pebble.acme", "Pebble")]; return J.Obj(("ok", true), ("handle", "pebble.acme"), ("role", "guest")); });
        var hub = (await Town.In(t.Open(), "c:bea")).Hub;
        using var g = new GuestInvite(hub, "tok", Soon);
        await g.Read();
        Assert.Equal((GuestInvite.At.Open, "Dev invited you to talk to Pebble", "Acme"), (g.Now, g.Title, g.Org!.Name));
        Assert.Contains("you don’t become a member of Acme", g.What);
        await g.Accept("  ");
        Assert.Equal((GuestInvite.At.In, true), (g.Now, hub.Repo.Item("s:pebble.acme") is not null));
        Assert.False(t.Of("/api/invites/tok/accept").Single().Body.Has("note"));
    });

    [Theory, InlineData("no", GuestInvite.At.No), InlineData("new", GuestInvite.At.Open), InlineData("in", GuestInvite.At.In)]
    public void A_guest_who_asked_hears_the_answer_on_the_page(string then, GuestInvite.At at) => Town.With(async t =>
    {
        var state = "new";
        t.B.On("GET", "/api/invites/tok", _ => ToTalk(state, state == "in" ? "guest" : null, true, true)).On("POST", "/api/invites/tok/accept", _ => { state = "asked"; return J.Obj(("state", "asked")); });
        using var g = new GuestInvite((await Town.In(t.Open(), "c:bea")).Hub, "tok", Soon);
        await g.Read();
        Assert.True(g.Asks);
        await g.Accept(" It's me ");
        Assert.Equal((GuestInvite.At.Asked, "It's me"), (g.Now, t.Of("/api/invites/tok/accept").Single().Body.S("note")));
        state = then;
        await Until.True(() => g.Now == at);
        if (then != "no") return;
        using var later = new GuestInvite(g.Hub, "tok", Soon);
        await later.Read();
        Assert.Equal(GuestInvite.At.No, later.Now);
        t.B.On("DELETE", "/api/invites/tok/accept", J.Obj(("ok", true)));
        await later.No();
        Assert.Equal("DELETE", t.Of("/api/invites/tok/accept").Last().Method);
    });

    [Theory]
    [InlineData(404, "invite_gone", GuestInvite.At.Over), InlineData(410, "link_over", GuestInvite.At.Over), InlineData(503, "busy", GuestInvite.At.Failed)]
    public void A_guests_link_that_cant_be_used_says_why(int status, string code, GuestInvite.At at) => Town.With(async t =>
    {
        t.B.On("GET", "/api/invites/tok", _ => FakeBeetle.Wrong(status, code, "No.")).On("GET", "/api/invites/other", ToTalk("new")).On("POST", "/api/invites/other/accept", _ => FakeBeetle.Wrong(409, "in_organization", "Bea is in Acme."));
        var hub = (await Town.In(t.Open(), "c:bea")).Hub;
        using var g = new GuestInvite(hub, "tok", Soon);
        await g.Read();
        Assert.Equal(at, g.Now);
        // Somebody of that very organization is no guest.
        using var o = new GuestInvite(hub, "other", Soon);
        await o.Read();
        await o.Accept();
        Assert.Equal(GuestInvite.At.NotYours, o.Now);
    });

    [Theory]
    [InlineData(410, "link_over", JoinOrg.At.Over), InlineData(404, "not_found", JoinOrg.At.Over), InlineData(403, "other_account", JoinOrg.At.Other), InlineData(409, "organizations_sign_in", JoinOrg.At.Again), InlineData(503, "organizations_unavailable", JoinOrg.At.Failed)]
    public void A_link_or_invitation_that_cant_be_used_says_why(int status, string code, JoinOrg.At at) => Town.With(async t =>
    {
        t.B.On("GET", "/api/org-invites/i1", _ => FakeBeetle.Wrong(status, code, "No."));
        var a = t.Open();
        await Town.In(a, "c:bea");
        var j = new JoinOrg(a, null, "i1", Soon);
        await j.Read();
        Assert.Equal((at, code), (j.Now, j.Problem!.Code));
    });

    [Fact]
    public void An_invitation_is_accepted_or_declined_as_it_is() => Town.With(async t =>
    {
        t.B.On("GET", "/api/org-invites/i1", J.Obj(("id", "i1"), ("org_id", "acme"), ("org_name", "Acme"), ("handle", "bea"), ("teams", J.Arr()), ("by", J.Obj())))
            .On("POST", "/api/org-invites/i1/accept", J.Obj(("org", J.Obj(("org_id", "acme"))), ("work_account", J.Obj(("id", "c:bea.acme")))))
            .On("POST", "/api/org-invites/i1/decline", J.Obj(("ok", true)));
        t.Device = J.Obj(("accounts", J.Arr()), ("invites", J.Arr([J.Obj(("id", "i1"), ("org_id", "acme"), ("org_name", "Acme"), ("handle", "bea"), ("by", J.Obj(("name", "Dev"))), ("teams", J.Texts(["Design", "Support"])))])));
        var a = t.Open();
        await Town.In(a, "c:bea");
        await a.Read();
        Assert.Equal(("Acme", "From Dev. To Design and Support"), (a.Device.Invites.Single().OrgName, a.Device.Invites.Single().About));
        Assert.True(a.HasOrgs);
        var j = new JoinOrg(a, null, "i1", Soon);
        await j.Read();
        Assert.Equal((JoinOrg.At.Open, "bea.acme", true), (j.Now, j.You, j.Handle.Ok));
        await j.Join();
        Assert.Equal((JoinOrg.At.In, "c:bea.acme"), (j.Now, j.Account));
        await j.No();
        Assert.Single(t.Of("/api/org-invites/i1/decline"));
    });

    // ---------- inviting ----------

    private static J InAcme(bool admin) => J.Obj(("org", J.Obj(("org_id", "acme"), ("name", "Acme"), ("role", admin ? "owner" : "member"))), ("can", J.Obj(("invite", true), ("members", admin ? "all" : "some"), ("team_admin", J.Texts(admin ? [] : ["t2"])))));

    [Fact]
    public void People_are_invited_line_by_line_and_each_says_what_became_of_it() => Town.With(async t =>
    {
        t.More = _ => InAcme(true);
        t.B.On("GET", "/api/org/teams", J.Obj(("teams", J.Arr([J.Obj(("id", "t1"), ("name", "Design")), J.Obj(("id", "t0"), ("name", "Admins"), ("admin_team", true))]))))
            .On("POST", "/api/org/invites", J.Obj(("results", J.Arr([J.Obj(("to", "ann@example.com"), ("ok", true), ("invite", J.Obj(("url", "https://beetle.test/#/org/invite/1")))), J.Obj(("to", "c:kim"), ("ok", false), ("error", J.Obj(("message", "kim is in Acme already."))))]))));
        var a = t.Open();
        var i = new Inviting((await Town.In(a, "c:ana.acme")).Hub);
        await i.LoadTeams();
        Assert.Equal(("Design", false, true, "Send"), (i.Teams.Single().Name, i.NeedsTeam, i.MayAdmin, i.Button));
        Assert.True(i.Paste(i.Lines[0], "ann@example.com, c:kim"));
        Assert.Equal(["ann", "kim"], i.Lines.Select(l => l.Handle));
        Assert.Equal("Send 2 invitations", i.Button);
        i.Add("no body");
        await i.Send();
        // One that misses something: nothing went.
        Assert.Equal(("Type an email address, or an id like c:bea.", 0), (i.Lines[2].Problem, t.Of("/api/org/invites").Count()));
        i.Remove(i.Lines[2]);
        i.Lines[0].Team = "t1";
        i.Lines[1].Admin = true;
        await i.Send();
        var sent = t.Of("/api/org/invites").Single().Body;
        Assert.Equal("""[{"to":"ann@example.com","handle":"ann","teams":["t1"]},{"to":"c:kim","handle":"kim","admin":true}]""", sent["people"].ToString());
        Assert.Equal((true, "https://beetle.test/#/org/invite/1", 1), (i.Lines[0].Sent, i.Lines[0].Url, i.Went));
        Assert.Equal((false, "kim is in Acme already."), (i.Lines[1].Sent, i.Lines[1].Problem));
        i.Lines[1].Called("Kim 2");
        Assert.Equal((null, "kim-2"), (i.Lines[1].Problem, i.Lines[1].Handle));
    });

    [Fact]
    public void Who_looks_after_a_team_invites_into_their_own() => Town.With(async t =>
    {
        t.More = _ => InAcme(false);
        t.B.On("GET", "/api/org/teams", J.Obj(("teams", J.Arr([J.Obj(("id", "t1"), ("name", "Design")), J.Obj(("id", "t2"), ("name", "Support")), J.Obj(("id", "t3"), ("name", "Sales"))]))));
        var a = t.Open();
        var i = new Inviting((await Town.In(a, "c:ana.acme")).Hub);
        Assert.Equal((true, false), (i.NeedsTeam, i.MayAdmin));
        i.Lines[0].Is("c:kim");
        Assert.Equal("Choose a team.", i.Lines[0].Lacks(true));
        await i.LoadTeams();
        // There is only one: it is chosen.
        Assert.Equal("t2", i.Lines[0].Team);
        Assert.Null(i.Lines[0].Lacks(true));
    });

    [Fact]
    public void A_link_says_what_it_gives_and_for_how_long()
    {
        var now = new DateTimeOffset(2027, 1, 2, 12, 0, 0, TimeSpan.Zero);
        var l = new OrgLink(J.Obj(("id", "l1"), ("url", "u"), ("teams", J.Arr([J.Obj(("id", "t1"), ("name", "Design"))])), ("ask", true), ("max", 10), ("used", 3), ("ends_at", When.Iso(now.AddDays(4))), ("state", "on")));
        Assert.Equal("Into Design · Used 3 of 10 · Ends in 4 days · Asks first", l.About(now));
        Assert.Equal("Used 3 of 10 · Ended · Asks first", l.About(now.AddDays(5), false));
        Assert.Equal("Doesn’t end", new OrgLink(J.Obj(("id", "l2"), ("url", "u"))).About(now));

        var c = new LinkChoices(today: new(2027, 1, 2));
        Assert.Equal($$"""{"max":null,"ask":false,"teams":[],"ends_at":"{{When.Iso(now.AddDays(7))}}"}""", c.Json(now).ToString());
        (c.Limited, c.Max, c.Ask, c.Ends) = (true, 5, true, "date");
        Assert.Equal((5, true, new DateTime(2027, 1, 16, 23, 59, 0)), (c.Json(now).I("max"), c.Json(now).B("ask"), When.Parse(c.Json(now).S("ends_at"))!.Value.LocalDateTime));
        c.Max = 0;
        Assert.False(c.Ok);
        // One that is changed keeps its end unless another is chosen.
        var keep = new LinkChoices(l);
        Assert.Equal(("keep", 10, true, "t1"), (keep.Ends, keep.Max, keep.Ask, keep.Teams.Single()));
        Assert.False(keep.Json(now).Has("ends_at"));
        Assert.False(new LinkChoices(needsTeam: true).Ok);
    }
}
