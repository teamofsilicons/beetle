using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using Beetle.App.Org;
using Beetle.App.Ui;
using Beetle.App.Views;
using Beetle.Core.Org;
using FakeBeetle = Beetle.Core.Tests.FakeBeetle;
using Town = Beetle.Core.Tests.Town;

namespace Beetle.App.Tests;

/// <summary>The first time with an organization, in Beetle's own window: choosing, making one, inviting, joining, and the first page in it.</summary>
[Faults]
public class OrgTests : InTown
{
    private static J O(params (string, J?)[] f) => J.Obj(f);
    private static J Acme(string role = "owner", bool make = true, bool ask = false, string members = "all", bool configure = true, bool home = true) => O(("space", O(("kind", "organization"), ("name", "Acme"), ("org_id", "acme"))),
        ("org", O(("org_id", "acme"), ("name", "Acme"), ("role", role), ("manage_admins", true), ("teams", J.Arr()), ("state", "ok"))), ("home_made", home),
        ("can", O(("home", true), ("configure", configure), ("make", make), ("ask", ask), ("invite", role != "member"), ("members", members), ("team_admin", J.Arr()))));
    private static readonly J Waits = O(("id", "inv-1"), ("org_id", "acme"), ("org_name", "Acme"), ("handle", "ana"), ("teams", J.Texts(["Design"])), ("by", O(("name", "Dev Marlow"))), ("url", Town.At + "/#/org/invite/inv-1"));
    private static J Device(params (string, J?)[] f) => f.Aggregate(O(("accounts", J.Arr()), ("orgs", J.Arr()), ("invites", J.Arr()), ("individual", O(("id", "c:ana")))), (d, x) => d.With(x.Item1, x.Item2));
    private static string? Title(Around a) => Find<TextBlock>(a.Shell, "begin-title")?.Text;

    [Fact]
    public void Who_is_new_says_first_how_they_will_use_it() => With([Ana], async a =>
    {
        await Until(() => Title(a) == "How will you use Beetle?", "the first choice");
        await Comes<Press>(a, "invite:inv-1");
        var words = Words(a.Shell);
        Assert.Contains("Acme invited you", words);
        Assert.Contains("From Dev Marlow. To Design", words);
        Assert.Contains("You can add the other at any time.", words);
        // Nothing is under it, and it can't be closed.
        Assert.Null(Find<FrameworkElement>(a.Shell, "where"));
        Assert.Null(Find<Press>(a.Shell, "begin-close"));
        Proof.Keep(a.Shell, "org-start");
        await Small(a, "org-start-small");
        Press(Find<Press>(a.Shell, "way-individual")!);
        await Until(() => a.Shell.Begun is null, "their own Beetle");
        Assert.Equal("individual", a.Town.Of("/api/me/start").Single().Body.S("as"));
        await Until(() => Find<Press>(a.Shell, "welcome-new") is not null, "the first page");
        Assert.Contains("Make your first silicon", Words(a.Shell));
        Proof.Keep(a.Shell, "first-page");
    }, t =>
    {
        t.Lists["c:ana"] = [];
        t.Device = Device(("invites", J.Arr([Waits])));
        t.More = _ => t.Of("/api/me/start").Any() ? J.Obj(("start", J.Null)) : O(("start", "choose"));
        t.B.On("POST", "/api/me/start", O(("start", J.Null), ("chosen", true)));
    });

    [Fact]
    public void Somebody_without_an_organization_sees_nothing_of_it() => With([Ana], async a =>
    {
        await Until(() => Words(a.Shell).Contains("Scout at home"), "the chats");
        Assert.Null(a.Shell.Begun);
        Assert.Contains(Words(a.Shell), w => w.StartsWith("Hello, ", StringComparison.Ordinal));
        Assert.Empty(a.Town.Of("/api/org"));
    });

    [Fact]
    public void An_organization_is_made_and_nothing_before_it_was_looked_at() => With([Ana], async a =>
    {
        a.Shell.Go("org/new");
        var name = await Comes<Box>(a, "org-name");
        Assert.False(Find<Press>(a.Shell, "org-next")!.IsEnabled);
        name.Text = "Acme";
        await Until(() => Find<TextBlock>(a.Shell, "org-id-says")?.Text.StartsWith("acme is taken.", StringComparison.Ordinal) == true || Make.WordsOf(Find<TextBlock>(a.Shell, "org-id-says")!).StartsWith("acme is taken.", StringComparison.Ordinal), "that it is taken");
        Assert.Contains("Free: acme-team, acme-2", Make.WordsOf(Find<TextBlock>(a.Shell, "org-id-says")!));
        Proof.Keep(a.Shell, "org-make-taken");
        Find<Box>(a.Shell, "org-id")!.Text = "Acme Inc";
        Assert.Equal("acme-inc", Find<Box>(a.Shell, "org-id")!.Text);
        await Until(() => Find<Press>(a.Shell, "org-next")!.IsEnabled, "that it is free");
        Assert.Contains("You’ll be ana.acme-inc.", Words(a.Shell));
        // Its name changes, and the id that was typed stays.
        name.Text = "Acme Works";
        Assert.Equal("acme-inc", Find<Box>(a.Shell, "org-id")!.Text);
        Proof.Keep(a.Shell, "org-make");
        await Small(a, "org-make-small");
        Press(Find<Press>(a.Shell, "org-next")!);
        await Comes<Press>(a, "org-make");
        Assert.Equal("Make Acme Works?", Title(a));
        Assert.DoesNotContain(a.Town.Of("/api/orgs"), x => x.Method == "POST");
        Proof.Keep(a.Shell, "org-make-look");
        // Back, and nothing that was typed is gone.
        Press(Find<Press>(a.Shell, "begin-back")!);
        await Until(() => Find<Box>(a.Shell, "org-name")?.Text == "Acme Works", "what was typed");
        Press(Find<Press>(a.Shell, "org-next")!);
        Press(await Comes<Press>(a, "org-make"));
        await Comes<Press>(a, "org-open");
        Assert.Equal("Acme Works is ready", Title(a));
        Assert.Contains("Choose ana.acme-inc on the next page.", Words(a.Shell));
        var sent = a.Town.Of("/api/orgs").Single(x => x.Method == "POST").Body;
        Assert.Equal(("acme-inc", "Acme Works", "ana"), (sent.S("org_id"), sent.S("name"), sent.S("handle")));
        Proof.Keep(a.Shell, "org-made");
    }, t => t.B
        .On("GET", "/api/orgs/available", x => x.Path.Contains("id=acme&", StringComparison.Ordinal) || x.Path.EndsWith("id=acme", StringComparison.Ordinal) ? O(("available", false), ("why", "acme is taken."), ("ideas", J.Texts(["acme-team", "acme-2"]))) : O(("available", true)))
        .On("POST", "/api/orgs", x => O(("org", O(("org_id", x.Body.S("org_id")), ("name", x.Body.S("name")))), ("work_account", O(("id", $"c:{x.Body.S("handle")}.{x.Body.S("org_id")}"))))));

    [Fact]
    public void People_are_invited_line_by_line_or_with_a_link() => With([Work], async a =>
    {
        a.Shell.Go("org/welcome");
        var to = await Comes<Box>(a, "invite-to");
        Assert.Equal("Who else is in Acme?", Title(a));
        Assert.Contains("Skip for now", Words(a.Shell));
        to.Text = "ann.chen@example.com";
        Assert.Equal("ann", Find<Box>(a.Shell, "invite-handle")!.Text);
        // A list in one line becomes a line for each.
        Press(Find<Press>(a.Shell, "invite-more")!);
        await Until(() => Make.Under(a.Shell).OfType<Box>().Count(b => AutomationProperties.GetAutomationId(b) == "invite-to") == 2, "another line");
        var second = Make.Under(a.Shell).OfType<Box>().Last(b => AutomationProperties.GetAutomationId(b) == "invite-to");
        second.Text = "kim@example.com, noor@example.com";
        Assert.Contains("Send 3 invitations", Words(a.Shell));
        await Until(() => Find<Press>(a.Shell, "invite-team") is not null, "the teams");
        Proof.Keep(a.Shell, "org-invite");
        await Small(a, "org-invite-small");
        Press(Find<Press>(a.Shell, "invite-send")!);
        await Until(() => Words(a.Shell).Contains("Done"), "that they went");
        Assert.Contains("kim is in Acme already.", Words(a.Shell));
        Assert.Equal(3, a.Town.Of("/api/org/invites").Single().Body["people"].Items.Count);
        Proof.Keep(a.Shell, "org-invited");

        Press(Find<Press>(a.Shell, "tab:link")!);
        await Comes<FrameworkElement>(a, "link-choices");
        Press(Find<Press>(a.Shell, "chip:t1")!);
        Proof.Keep(a.Shell, "org-link");
        Press(Find<Press>(a.Shell, "link-make")!);
        var made = await Comes<Box>(a, "link-made");
        Assert.Equal(Town.At + "/#/org/join/abcdef1234", made.Text);
        Assert.Equal("t1", a.Town.Of("/api/org/links").Single().Body["teams"].Items.Single().Text);
        Press(Find<Press>(a.Shell, "link-qr")!);
        a.Shell.UpdateLayout();
        Proof.Keep(a.Shell, "org-link-made");
        Press(Find<Press>(a.Shell, "who-done")!);
        Assert.Null(a.Shell.Begun);
    }, t =>
    {
        t.More = _ => Acme();
        t.B.On("GET", "/api/org/teams", O(("teams", J.Arr([O(("id", "t1"), ("name", "Design")), O(("id", "t2"), ("name", "Support"))]))))
            .On("POST", "/api/org/links", O(("id", "l1"), ("url", Town.At + "/#/org/join/abcdef1234"), ("teams", J.Arr([O(("id", "t1"), ("name", "Design"))])), ("ask", false), ("used", 0), ("ends_at", When.Iso(DateTimeOffset.UtcNow.AddDays(7))), ("state", "on")))
            .On("POST", "/api/org/invites", x => O(("results", J.Arr(x.Body["people"].Items.Select(p => p.S("handle") == "kim" ? O(("to", p.S("to")), ("ok", false), ("error", O(("code", "already_member"), ("message", "kim is in Acme already.")))) : O(("to", p.S("to")), ("ok", true), ("invite", O(("url", Town.At + "/#/org/invite/x")))))))));
    });

    private static J Link(string state = "new", bool ask = false) => O(("org", O(("org_id", "acme"), ("name", "Acme"))), ("by", O(("name", "Dev Marlow"))), ("teams", J.Texts(["Design"])), ("ask", ask), ("me", O(("id", "c:ana"), ("state", state), ("handle", "ana"))));

    [Fact]
    public void A_link_says_what_they_can_see_before_anything_is_agreed_to() => With([Ana], async a =>
    {
        a.Shell.Go("org/join/abcdef1234");
        await Until(() => Title(a) == "Join Acme on Beetle" && Find<Press>(a.Shell, "join-go")?.IsEnabled == true, "the page");
        var words = Words(a.Shell);
        Assert.Contains("Dev Marlow invited you to Design", words);
        Assert.Contains("What Acme can see", words);
        Assert.Contains(words, w => w.StartsWith("When and how much, not what.", StringComparison.Ordinal));
        Assert.Contains(words, w => w.StartsWith("Your individual account stays yours.", StringComparison.Ordinal));
        Assert.Contains("You’ll be ana.acme.", words);
        Proof.Keep(a.Shell, "org-join");
        await Small(a, "org-join-small");
        Press(Find<Press>(a.Shell, "join-go")!);
        await Comes<Press>(a, "join-in");
        Assert.Equal("You’re in Acme", Title(a));
        Proof.Keep(a.Shell, "org-joined");
        // (Escape goes back to what was under it.)
        a.Shell.EndBegin();
        Assert.Contains("Scout at home", Words(a.Shell));
    }, t => t.B.On("GET", "/api/org-links/abcdef1234", Link()).On("GET", "/api/org-links/abcdef1234/handle", O(("available", true)))
        .On("POST", "/api/org-links/abcdef1234/join", O(("state", "in"), ("work_account", O(("id", "c:ana.acme"))))));

    [Fact]
    public void Each_state_of_a_link_and_an_invitation_has_its_page() => With([Ana], async a =>
    {
        async Task Shows(string where, string title, string id, string picture)
        {
            a.Shell.Go(where);
            await Until(() => Title(a) == title, $"{title}, not {Title(a)}");
            await Comes<Press>(a, id);
            Proof.Keep(a.Shell, picture);
        }
        await Shows("org/join/ask-first", "Join Acme on Beetle", "join-go", "org-join-asks");
        Assert.Contains("Ask to join", Words(a.Shell));
        await Until(() => Find<Press>(a.Shell, "join-go")!.IsEnabled, "a free handle");
        Find<Box>(a.Shell, "join-note")!.Text = "I work with Dev";
        Press(Find<Press>(a.Shell, "join-go")!);
        await Until(() => Title(a) == "You asked to join", "that they asked");
        Assert.Equal("I work with Dev", a.Town.Of("/api/org-links/ask-first/join").Single().Body.S("note"));
        Proof.Keep(a.Shell, "org-join-asked");
        await Shows("org/join/is-over-now", "This link doesn’t work any more", "join-over", "org-join-over");
        await Shows("org/join/member-is", "You’re in Acme already", "join-open", "org-join-member");
        await Shows("org/invite/inv-1", "Join Acme on Beetle", "join-decline", "org-invited-page");
        await Shows("org/invite/inv-other", "This invitation is for another account", "join-other", "org-invite-other");
        a.Town.B.On("GET", "/api/org-links/not-now-1", _ => FakeBeetle.Wrong(503, "organizations_away", "Silicon Organizations isn’t answering.", "Try again in a moment."));
        await Shows("org/join/not-now-1", "The link", "try-again", "org-join-failed");
    }, t => t.B.On("GET", "/api/org-links/ask-first", Link(ask: true)).On("GET", "/api/org-links/ask-first/handle", O(("available", true))).On("POST", "/api/org-links/ask-first/join", O(("state", "asked")))
        .On("GET", "/api/org-links/is-over-now", _ => FakeBeetle.Wrong(410, "link_over", "This link doesn’t work any more.")).On("GET", "/api/org-links/member-is", Link("member"))
        .On("GET", "/api/org-invites/inv-1", Waits).On("GET", "/api/org-invites/inv-other", _ => FakeBeetle.Wrong(403, "other_account", "This invitation is for another account.")));

    [Fact]
    public void A_guest_sees_whose_silicon_it_is_and_lands_in_its_chat() => With([Ana], async a =>
    {
        a.Shell.Go("invite/abcdef1234");
        await Comes<Press>(a, "guest-go");
        Assert.Equal("Dev Marlow invited you to talk to Pebble", Title(a));
        var words = Words(a.Shell);
        Assert.Contains("A silicon of Acme", words);
        // Nobody has met it yet: what it is stands beside its name.
        Assert.NotNull(Find<FrameworkElement>(a.Shell, "ai-mark"));
        Assert.Contains("What Acme can see", words);
        Proof.Keep(a.Shell, "guest");
        await Small(a, "guest-small");
        Press(Find<Press>(a.Shell, "guest-go")!);
        await Until(() => a.Shell.Begun is null && a.Shell.Chat?.Chat.Key == "s:pebble.acme", "its chat");
        a.Shell.Go("invite/asks-first-1");
        await Comes<Press>(a, "guest-go");
        Assert.Contains("A word to who lets you in", Words(a.Shell));
        Proof.Keep(a.Shell, "guest-asks");
        Press(Find<Press>(a.Shell, "guest-go")!);
        await Comes<Press>(a, "guest-asked");
        Proof.Keep(a.Shell, "guest-asked");
        await Until(() => Title(a) == "You can’t talk to Pebble", "the answer");
        Proof.Keep(a.Shell, "guest-no");
        Press(Find<Press>(a.Shell, "guest-no")!);
        await Until(() => a.Shell.Begun is null, "the chats again");
        Assert.Contains(a.Town.B.Heard, h => h.Method == "DELETE" && h.Path == "/api/invites/asks-first-1/accept");
        a.Shell.Go("invite/is-over-now");
        await Comes<Press>(a, "guest-over");
    }, t =>
    {
        var asked = false;
        J To(string? state, bool ask = false) => O(("silicon", O(("id", "si:pebble.acme"), ("handle", "pebble.acme"), ("name", "Pebble"), ("description", "Answers what customers ask."))), ("by", O(("name", "Dev Marlow"))), ("me", O(("id", "c:ana"), ("state", state))), ("org", O(("name", "Acme"))), ("ask", ask ? true : null));
        t.B.On("GET", "/api/invites/abcdef1234", To("new")).On("POST", "/api/invites/abcdef1234/accept", _ => { t.Lists["c:ana"] = [.. t.Lists["c:ana"], Town.Chat("s:pebble.acme", "Pebble")]; return O(("handle", "pebble.acme"), ("role", "guest")); })
            .On("GET", "/api/invites/asks-first-1", _ => To(asked ? "no" : "new", true)).On("POST", "/api/invites/asks-first-1/accept", _ => { asked = true; return O(("state", "asked")); }).On("DELETE", "/api/invites/asks-first-1/accept", O(("ok", true)))
            .On("GET", "/api/invites/is-over-now", _ => FakeBeetle.Wrong(410, "link_over", "This link doesn’t work any more."));
    });

    [Fact]
    public void Their_organizations_are_a_list_with_one_thing_to_do_on_each() => With([Ana, Work], async a =>
    {
        await Until(() => a.Of(Work).Repo.Me is not null, "the other account");
        a.Shell.Go("start/org");
        await Comes<FrameworkElement>(a, "org:globex");
        var words = Words(a.Shell);
        Assert.Equal(1, words.Count(w => w == "Acme"));
        Assert.Contains("ana.globex · Member", words);
        Proof.Keep(a.Shell, "org-list");
        // One that is signed in here opens at once.
        Press(Find<Press>(a.Shell, "org:acme")!);
        Assert.Same(a.Of(Work), Here.Hub);
        Assert.Null(a.Shell.Begun);
    }, t =>
    {
        t.Device = Device(("orgs", J.Arr([O(("org_id", "globex"), ("name", "Globex"), ("role", "member"), ("work_account", O(("id", "c:ana.globex"))))])));
        t.B.On("GET", "/api/orgs", O(("orgs", J.Arr()), ("invites", J.Arr())));
    });

    [Fact]
    public void A_sign_in_from_before_organizations_is_asked_for_once_more() => With([Ana], async a =>
    {
        a.Shell.Go("start/org");
        await Comes<Press>(a, "ask-again");
        Assert.Contains("To show your organizations, Silicon Accounts asks once more.", Words(a.Shell));
        Proof.Keep(a.Shell, "org-again");
    }, t => t.B.On("GET", "/api/orgs", _ => FakeBeetle.Wrong(409, "organizations_sign_in", "Sign in again.")));

    [Fact]
    public void The_first_page_in_an_organization_goes_by_what_they_may_do() => With([Work], async a =>
    {
        await Until(() => Words(a.Shell).Contains("Make Acme’s first silicon"), "the first page");
        Assert.NotNull(Find<Press>(a.Shell, "welcome-invite"));
        Proof.Keep(a.Shell, "org-first-page");
        // Without a Home the first silicon begins with one.
        a.Shell.Go("new");
        await Until(() => Find<Press>(a.Shell, "make-home") is not null, "the Home first");
        Assert.False(Find<Press>(a.Shell, "make-home")!.IsEnabled);
        Assert.Contains("Connect at least one.", Words(a.Shell));
        Assert.Contains("Acme’s Home", Words(a.Shell));
        Proof.Keep(a.Shell, "org-first-home");
        // A member while there are none, who may only ask.
        a.Town.More = _ => Acme("member", false, true, "some", false, false);
        await Here.Repo.Load();
        a.Shell.Go("");
        await Until(() => Words(a.Shell).Contains("Acme has no silicons for you yet"), "what a member sees");
        Assert.Contains("Ask for a silicon", Words(a.Shell));
        Proof.Keep(a.Shell, "org-first-member");
    }, t =>
    {
        t.Lists["c:ana.acme"] = [];
        t.More = _ => Acme(home: false);
        t.B.On("GET", "/api/home", O(("ready", false), ("providers", J.Arr([O(("id", "claude"), ("name", "Claude"), ("plugin", "claude-code"), ("about", "Claude Pro and Max"), ("accounts", J.Arr())), O(("id", "chatgpt"), ("name", "ChatGPT"), ("plugin", "codex"), ("about", "Plus and Pro"), ("accounts", J.Arr()))]))));
    });

    [Fact]
    public void Who_was_let_in_is_shown_the_silicons_that_are_for_them_once() => With([Work], async a =>
    {
        await Until(() => Words(a.Shell).Contains("You’re in Acme"), "the note");
        Assert.Contains("These silicons are for you.", Words(a.Shell));
        Proof.Keep(a.Shell, "org-in");
        a.Shell.CloseSheets();
        a.Shell.SignedIn();
        await Task.Delay(300);
        Assert.DoesNotContain("You’re in Acme", Words(a.Shell));
    }, t =>
    {
        t.More = _ => Acme("member", false, true, "some");
        t.B.On("GET", "/api/org", O(("me", O(("role", "member"), ("joined_at", When.Iso(DateTimeOffset.UtcNow.AddHours(-2)))))));
    });

    [Fact]
    public void An_invitation_is_in_the_menu_and_its_page_says_whose_it_is() => With([Ana, Work], async a =>
    {
        // They are read as the line to Beetle is there.
        await a.Feed.Opened;
        await a.Feed.Send(O(("type", "hello")));
        await Until(() => a.Accounts.Device.Invites.Count == 1, "the invitation");
        Press(Find<Press>(a.Shell, "me")!);
        Assert.Equal("Globex invited you", Name(Menu(a)[0]));
        var open = Menu(a)[0];
        Find<FootPanel>(a.Shell, "foot")!.Opened!.IsOpen = false;
        Press(open);
        await Until(() => Title(a) == "Join Globex on Beetle", "its page");
        Assert.Contains("c:ana", Words(a.Shell));
        var another = AccountsHere.Another().Items.OfType<MenuItem>().Select(Name).ToList();
        Assert.Equal(["Another Silicon Account", "Sign out of this account"], another.TakeLast(2));
        Assert.Equal(3, another.Count);
    }, t =>
    {
        var i = Waits.With("org_id", "globex").With("org_name", "Globex");
        t.Device = Device(("invites", J.Arr([i])));
        t.B.On("GET", "/api/org-invites/inv-1", i);
    });
}
