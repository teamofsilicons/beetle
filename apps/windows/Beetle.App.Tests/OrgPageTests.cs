using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using Beetle.App.Org;
using Beetle.App.Ui;
using Beetle.App.Views;
using Beetle.Core.Org;
using FakeBeetle = Beetle.Core.Tests.FakeBeetle;
using Town = Beetle.Core.Tests.Town;

namespace Beetle.App.Tests;

/// <summary>Inside an organization, in Beetle's own window: its pages in Settings, who can use a silicon, making one or asking for one, and what is said when something isn't theirs.</summary>
public class OrgPageTests : InTown
{
    private static J O(params (string, J?)[] f) => J.Obj(f);

    /// <summary>An organization with people, teams, silicons and a Home, as Beetle answers about it to one of its own.</summary>
    private sealed class Acme
    {
        public const string AsOwner = "home usage configure make invite settings security owners teams bring", AsMember = "ask";
        public string Role { get; set; } = "owner";
        public string May { get; set; } = AsOwner;
        public string State { get; set; } = "ok";
        public J Use { get; set; } = Core.Org.Use.Rest.Json;
        public J Settings { get; set; } = O(("use", "everyone"), ("guests", "managers"), ("rights", O(("home", Chosen("t1")), ("usage", Chosen()), ("configure", Chosen()), ("make", Chosen("t1", "u-mila")))));
        private static J Chosen(string? team = null, string? person = null) => O(("teams", J.Texts(team is null ? [] : [team])), ("people", J.Texts(person is null ? [] : [person])));
        private bool Runs => Role != "member";

        public J Me => O(("space", O(("kind", "organization"), ("name", "Acme"), ("org_id", "acme"))), ("org", O(("org_id", "acme"), ("name", "Acme"), ("role", Role), ("state", State), ("teams", J.Arr()))), ("home_made", true),
            ("can", May.Split(' ').Aggregate(O(("members", Runs ? "all" : "some"), ("activity", Runs ? "all" : "own"), ("team_admin", J.Arr())), (can, w) => can.With(w, true))));
        private static J Person(string id, string name, string role, string? team = null, bool here = false) => O(("uuid", "u-" + id), ("id", $"c:{id}.acme"), ("handle", id), ("name", name), ("role", role), ("teams", J.Arr(team is null ? [] : [O(("id", team), ("name", team == "t1" ? "Design" : "Support"))])), ("here", here), ("last_seen", "2026-12-30T10:00:00Z"));
        public static readonly J People = O(("all", true), ("members", J.Arr(Person("work", "Ana Ruiz", "owner", null, true), Person("dev", "Dev Marlow", "owner"), Person("cy", "Cy Park", "admin"), Person("mila", "Mila Novak", "member", "t2", true), Person("bo", "Bo Chen", "member", "t1"), Person("theo", "Theo Park", "member"), Person("ines", "Inès Moreau", "member", "t2"), Person("kim", "Kim Vale", "member", "t1"))));
        public static readonly J Teams = O(("teams", J.Arr(O(("id", "t1"), ("name", "Design"), ("members", J.Texts(["u-bo", "u-kim"]))), O(("id", "t2"), ("name", "Support"), ("members", J.Texts(["u-mila", "u-ines"]))))));
        private J Silicon(string name, string about, string maker, J use, string? words = null, int guests = 0, string state = "running") => O(("handle", name.ToLowerInvariant() + ".acme"), ("id", $"si:{name.ToLowerInvariant()}.acme"), ("displayName", name), ("description", about), ("stage", "deployed"), ("owner", "org:acme"), ("role", Runs ? "custodian" : "guest"),
            ("org", O(("org_id", "acme"), ("name", "Acme"))), ("maker", O(("name", maker))), ("use", use), ("for", words), ("guests_count", guests), ("status", O(("state", state))), ("isis", J.Arr()), ("apps", J.Arr()),
            ("can", O(("use", true), ("manage", Runs), ("log", Runs), ("files", Runs), ("who", Runs), ("guests", Runs), ("remove", Runs))));
        public J[] Silicons => [Silicon("Pebble", "Answers what customers ask.", "Dev Marlow", Use, null, 1), Silicon("Atlas", "Designs pages and pictures.", "Mila Novak", Core.Org.Use.Only(new(["t1"], ["u-mila"])).Json, "Design and Mila Novak"), Silicon("Ledger", "Keeps the books.", "Cy Park", Core.Org.Use.Only(Core.Org.Chosen.Nobody).Json, null, 0, "paused")];
        public J Who(params string[] lost) => O(("use", Use), ("org_use", "everyone"), ("open", false), ("all", true), ("lost", J.Texts(lost)), ("people", J.Arr(People["members"].Items.Select(p => p.With("why", p.S("role") == "member" ? "everyone" : p.S("role"))))),
            ("guests", J.Arr(O(("id", "c:sam"), ("name", "Sam Okoye"), ("by", O(("name", "Dev Marlow")))))));

        public void Answers(Town t)
        {
            t.Uuids["c:ana.acme"] = "u-work";
            t.More = _ => Me;
            t.Lists["c:ana.acme"] = [Town.Chat("s:pebble.acme", "Pebble", 1), Town.Chat("s:atlas.acme", "Atlas"), Town.Chat("s:ledger.acme", "Ledger").With("state", "paused"), Town.Chat("c:bo", "Bo Chen")];
            t.B.On("GET", "/api/silicons", _ => O(("items", J.Arr(Silicons)))).On("GET", "/api/silicons/pebble.acme", _ => Silicons[0]).On("GET", "/api/silicons/atlas.acme", _ => Silicons[1])
                .On("GET", "/api/org", _ => O(("org", O(("org_id", "acme"), ("name", "Acme"))), ("me", O(("role", Role))), ("counts", O(("members", 8), ("silicons", 3))), ("settings", Runs ? Settings : null), ("state", State)))
                .On("GET", "/api/org/members", _ => People).On("GET", "/api/org/teams", Teams)
                .On("GET", "/api/org/silicons", _ => O(("silicons", J.Arr(Silicons)), ("elsewhere", Runs ? J.Arr(O(("uuid", "u-heron"), ("id", "si:heron.acme"), ("name", "Heron"))) : J.Arr())))
                .On("GET", "/api/org/invites", O(("sent", J.Arr()), ("links", J.Arr()), ("asked", J.Arr(O(("id", "a1"), ("who", O(("id", "c:noor"), ("name", "Noor Aziz"))), ("handle", "noor"), ("note", "I work with Dev"))))))
                .On("GET", "/api/org/owners", O(("offers", J.Arr())))
                .On("GET", "/api/org/activity", O(("people", J.Arr(O(), O(), O())), ("by_day", J.Arr(O(("sent", 1204), ("calls", 9)), O(("sent", 86), ("calls", 2))))))
                .On("PATCH", "/api/org/settings", a => { Settings = a.Body.Has("rights") ? Settings.With("rights", Settings["rights"].Merge(a.Body["rights"])) : Settings.Merge(a.Body); return O(("settings", Settings)); })
                .On("GET", "/api/silicons/pebble.acme/who", _ => Who()).On("PUT", "/api/silicons/pebble.acme/who", a => { Use = a.Body["use"]; return Who("Theo Park", "Inès Moreau", "Mila Novak"); })
                .On("GET", "/api/silicons/pebble.acme/share", O(("link", J.Null), ("guests", J.Arr()), ("invites", J.Arr())))
                .On("GET", "/api/silicons/pebble.acme/logs*", O(("items", J.Arr())))
                .On("GET", "/api/silicon-requests", O(("items", J.Arr()), ("blocked", J.Arr())))
                .On("GET", "/api/people/search?q=*", O(("items", J.Arr())))
                .On("GET", "/api/home", _ => O(("ready", true), ("live", true), ("usage", May.Contains("usage", StringComparison.Ordinal)), ("can", O(("usage", May.Contains("usage", StringComparison.Ordinal)), ("configure", May.Contains("configure", StringComparison.Ordinal)))),
                    ("providers", J.Arr(O(("id", "claude"), ("name", "Claude"), ("plugin", "claude-code"), ("accounts", J.Arr(O(("id", "a"), ("name", "Team Max"), ("connected", true), ("meters", J.Arr(O(("label", "5 hour limit"), ("used", 0.3), ("windowSecs", 18000)), O(("label", "Weekly limit"), ("used", 0.82), ("windowSecs", 604800))))))))))));
        }
    }
    private static readonly SignIn Me = new(Town.At, "sid-work", "c:ana.acme") { Uuid = "u-work" };
    private static void Inside(Func<Around, Acme, Task> what, Action<Acme>? how = null, Action<Town>? also = null)
    {
        var acme = new Acme();
        how?.Invoke(acme);
        With([Me], async a => { await Until(() => Here.Repo.Loaded && Here.Repo.Silicons.Count > 0, "the account"); await what(a, acme); }, t => { acme.Answers(t); also?.Invoke(t); });
    }
    private static List<string> Sections(Around a) => [.. Make.Under(a.Shell).OfType<Press>().Select(AutomationProperties.GetAutomationId).Where(i => i.StartsWith("section-", StringComparison.Ordinal)).Select(i => i[8..])];
    private static bool Says(Around a, string words) => Words(a.Shell).Any(w => w.Contains(words, StringComparison.Ordinal));

    [Fact]
    public void The_overview_shows_what_it_is_and_what_waits() => Inside(async (a, _) =>
    {
        a.Shell.Go("org");
        await Comes<FrameworkElement>(a, "org-facts");
        await Until(() => Find<FrameworkElement>(a.Shell, "waits:a1") is not null, "who asks to join");
        var words = Words(a.Shell);
        Assert.Contains("acme · 8 people · 3 silicons", words);
        Assert.Contains("You’re an owner, as ana.acme.", words);
        Assert.Contains("Noor Aziz asks to join", words);
        Assert.Contains("1,290", words.Select(w => w.Replace('.', ',').Replace(' ', ',').Replace('\u00a0', ',')));
        Assert.Contains("Acme’s silicons share one Home and can read each other’s files.", words);
        await Until(() => Says(a, "1 model account connected"), "its Home");
        // Its parts stand together under its name, and nobody's "Your silicons" is among them.
        Assert.Equal(["general", "notifications", "calls", "storage", "org", "org-profile", "org-members", "org-teams", "org-invites", "org-silicons", "org-home", "org-guests", "org-activity", "org-security", "org-owners", "org-leave", "widgets", "computer", "account", "privacy", "devices", "updates", "help"], Sections(a));
        Proof.Keep(a.Shell, "org-overview");
        await Small(a, "org-overview-small");
    });

    [Fact]
    public void Its_silicons_say_who_each_is_for() => Inside(async (a, _) =>
    {
        a.Shell.Go("org/silicons");
        await Comes<FrameworkElement>(a, "org-silicon:atlas.acme");
        var words = Words(a.Shell);
        foreach (var w in new[] { "New silicons are for", "Everyone", "Design and Mila Novak", "1 guest · by Dev Marlow", "Only owners and admins", "Paused · Keeps the books.", "Bring one to Beetle", "Heron" }) Assert.Contains(w, words);
        Proof.Keep(a.Shell, "org-silicons");
        await Small(a, "org-silicons-small");
        Press(Find<Press>(a.Shell, "bring:u-heron")!);
        await Comes<Press>(a, "confirm-yes");
        Assert.Contains("It stops where it runs now, because it gets a new key. Then it lives in Acme’s Home.", Words(a.Shell));
        Proof.Keep(a.Shell, "org-bring");
        a.Shell.CloseSheets();
        // One of them opens at who can use it, inside of the list it came from.
        Press(Find<Press>(a.Shell, "org-silicon:pebble.acme")!);
        await Comes<FrameworkElement>(a, "use-ways");
        Assert.Equal("silicons/pebble.acme/who", a.Shell.Settings!.At);
        Press(Find<Press>(a.Shell, "settings-over")!);
        await Comes<FrameworkElement>(a, "org-list");
    });

    [Fact]
    public void Rights_to_its_Home_are_given_to_teams_and_people() => Inside(async (a, acme) =>
    {
        a.Shell.Go("org/home");
        var right = await Comes<FrameworkElement>(a, "right:usage");
        Assert.True(Says(a, "Owners and admins always can. Give a right to teams or to single people."));
        Assert.True(Says(a, "At Silicon Organizations it’ll say that you made them. Beetle notes who asked."));
        Press(Find<Press>(a.Shell, "have:home")!);
        await Until(() => Says(a, "5 people now"), "who sees the Home");
        Proof.Keep(a.Shell, "org-home");
        await Small(a, "org-home-small");
        Press(Find<Press>(right.IsLoaded ? right : Find<FrameworkElement>(a.Shell, "right:usage")!, "add-who")!);
        var find = await Comes<Box>(a, "pick-find");
        Assert.Contains("Who can see usage?", Words(a.Shell));
        Assert.Contains("Owner, always", Words(a.Shell));
        Press(Find<Press>(a.Shell, "pick:t2")!);
        Assert.Equal("Chosen", AutomationProperties.GetItemStatus(Find<Press>(a.Shell, "pick:t2")!));
        Proof.Keep(a.Shell, "org-pick");
        await Small(a, "org-pick-small");
        // Accents don't keep anybody from being found.
        find.Text = "ines";
        await Until(() => Find<Press>(a.Shell, "pick:u-bo") is null, "only who was looked for");
        Press(Find<Press>(a.Shell, "pick:u-ines")!);
        Press(Find<Press>(a.Shell, "pick-done")!);
        await Until(() => acme.Settings["rights"]["usage"]["teams"].Items.Count == 1, "that it was saved");
        Assert.Equal("u-ines", acme.Settings["rights"]["usage"]["people"].Items.Single().Text);
        Assert.Equal("t1", acme.Settings["rights"]["home"]["teams"].Items.Single().Text);
        await Until(() => Says(a, "Undo"), "the way back");
        Proof.Keep(a.Shell, "org-home-given");
        Press(Make.Under(a.Shell).OfType<Press>().Last(p => AutomationProperties.GetName(p) == "Undo"));
        await Until(() => acme.Settings["rights"]["usage"]["teams"].Items.Count == 0, "that it is as it was");
    });

    [Fact]
    public void Who_can_use_a_silicon_is_chosen_in_its_settings() => Inside(async (a, acme) =>
    {
        a.Shell.Go("silicon/pebble.acme/who");
        await Comes<FrameworkElement>(a, "use-ways");
        var words = Words(a.Shell);
        foreach (var w in new[] { "Like the rest of Acme", "Now: everyone.", "Everyone in Acme", "Only who I choose", "Owners and admins can always use it.", "8 people", "Sam Okoye" }) Assert.Contains(w, words);
        // It has no "Share": who it is for says it.
        Assert.Null(Find<Press>(a.Shell, "tab-share"));
        Proof.Keep(a.Shell, "silicon-who");
        await Small(a, "silicon-who-small");
        Press(Find<Press>(a.Shell, "use-chosen")!);
        await Comes<Press>(a, "pick:t1");
        Press(Find<Press>(a.Shell, "pick:t1")!);
        Press(Find<Press>(a.Shell, "pick-done")!);
        await Until(() => Says(a, "Theo Park and 2 others can’t use Pebble any more."), "who lost it");
        Assert.Equal(("chosen", "t1"), (acme.Use.S("who"), acme.Use["teams"].Items.Single().Text));
        Assert.Contains("Only these people can talk to Pebble. Acme’s other silicons can still read its files, so don’t keep secrets in it.", Words(a.Shell));
        Proof.Keep(a.Shell, "silicon-who-chosen");
        // A guest is taken out only when that was asked.
        Press(Find<Press>(a.Shell, "guest-out:c:sam")!);
        await Comes<Press>(a, "confirm-yes");
        Assert.Contains("Sam Okoye can’t talk to Pebble any more. To come back, Sam Okoye needs a new invitation.", Words(a.Shell));
        a.Shell.CloseSheets();
    });

    [Fact]
    public void Letting_somebody_in_asks_first_to_what() => Inside(async (a, acme) =>
    {
        a.Shell.OpenChat("s:pebble.acme");
        LetIn.Ask("pebble.acme");
        await Comes<Press>(a, "let-one");
        Assert.Contains("They talk to Pebble from their own account. They see nothing else of Acme.", Words(a.Shell));
        Proof.Keep(a.Shell, "org-let-in");
        await Small(a, "org-let-in-small");
        Press(Find<Press>(a.Shell, "let-one")!);
        var to = await Comes<Box>(a, "share-to");
        // Somebody of Acme isn't a guest.
        to.Text = "theo.acme";
        await Until(() => Find<Press>(a.Shell, "let-member") is not null, "that Theo is one of them");
        Assert.Contains("Theo Park is in Acme. Let them use Pebble?", Words(a.Shell));
        Proof.Keep(a.Shell, "org-share");
        a.Shell.CloseSheets();
    });

    [Fact]
    public void Before_a_work_log_opens_it_is_said_what_can_be_in_it() => Inside(async (a, _) =>
    {
        a.Shell.Go("silicon/pebble.acme/logs");
        await Comes<Press>(a, "log-open");
        Assert.Contains("What people wrote to Pebble can be in here. That you opened it is noted in Acme’s activity.", Words(a.Shell));
        Assert.DoesNotContain(a.Town.B.Heard, x => x.Path.Contains("/logs", StringComparison.Ordinal));
        Proof.Keep(a.Shell, "silicon-log-first");
        Press(Find<Press>(a.Shell, "log-open")!);
        await Until(() => a.Town.B.Heard.Any(x => x.Path.Contains("/logs", StringComparison.Ordinal)), "the log");
    });

    [Fact]
    public void A_silicon_is_made_for_who_they_choose() => Inside(async (a, _) =>
    {
        a.Shell.Go("new");
        var name = await Comes<Box>(a, "silicon-name");
        await Comes<FrameworkElement>(a, "use-ways");
        name.Text = "Scribe";
        await Until(() => Says(a, "si:scribe.acme is free."), "that the id is free");
        var words = Words(a.Shell);
        Assert.Contains(".acme", words);
        Assert.Contains("It belongs to Acme.", words);
        Assert.Contains("Acme’s silicons share one Home and can read each other’s files. So tell a silicon only what people who use the others may know too.", words);
        Proof.Keep(a.Shell, "org-create");
        await Small(a, "org-create-small");
    }, null, t => t.B.On("GET", "/api/ids/available?id=*", O(("available", true))));

    [Fact]
    public void A_member_asks_for_one_and_sees_only_what_is_theirs() => Inside(async (a, acme) =>
    {
        a.Shell.Go("new");
        var name = await Comes<Box>(a, "ask-name");
        Assert.Contains("Acme’s owners and admins make it, or say why not.", Words(a.Shell));
        Assert.False(Find<Press>(a.Shell, "ask-send")!.IsEnabled);
        name.Text = "Scribe";
        Find<Box>(a.Shell, "ask-about")!.Text = "Writes down what customers ask, every evening.";
        Proof.Keep(a.Shell, "org-ask");
        // What was typed is there again.
        a.Shell.Go("");
        a.Shell.Go("new");
        Assert.Equal("Scribe", (await Comes<Box>(a, "ask-name")).Text);
        Press(Find<Press>(a.Shell, "ask-send")!);
        await Comes<Press>(a, "asked-see");
        Assert.Contains("You asked for Scribe", Words(a.Shell));
        Assert.Equal(("Scribe", "Writes down what customers ask, every evening."), (a.Town.Of("/api/org/silicon-requests").Single().Body.S("name"), a.Town.Of("/api/org/silicon-requests").Single().Body.S("about")));
        Proof.Keep(a.Shell, "org-asked");

        // Its Home isn't theirs to see, nor who has a right to it; and nothing at the foot leads there.
        Assert.Null(Find<Press>(a.Shell, "home"));
        a.Shell.Go("org");
        await Comes<FrameworkElement>(a, "org-facts");
        Assert.Equal(["org", "org-silicons"], Sections(a).Where(s => s.StartsWith("org", StringComparison.Ordinal)));
        Assert.Null(Find<FrameworkElement>(a.Shell, "org-home-row"));
        Proof.Keep(a.Shell, "org-overview-member");
        a.Shell.Go("home");
        await Comes<FrameworkElement>(a, "org-shut");
        Assert.Contains("Only owners and admins can see this.", Words(a.Shell));
        Proof.Keep(a.Shell, "org-not-theirs");
        Assert.DoesNotContain(a.Town.B.Heard, x => x.Path == "/api/home");

        // They are made an admin while they look at it: the other parts come by themselves.
        a.Shell.Go("org");
        (acme.Role, acme.May) = ("admin", "home usage configure make invite settings security teams bring");
        await Here.Repo.Load();
        await Until(() => Sections(a).Contains("org-home"), "what an admin has");
        await Until(() => Says(a, "You’re an admin, as ana.acme."), "what they are now");
    }, x => (x.Role, x.May) = ("member", Acme.AsMember), t => t.B.On("POST", "/api/org/silicon-requests", O(("id", "r1"))));

    [Fact]
    public void What_is_known_stays_when_nothing_answers() => Inside(async (a, acme) =>
    {
        a.Shell.Go("org/silicons");
        await Comes<FrameworkElement>(a, "org-list");
        // Silicon Organizations doesn't answer: nothing of it can be changed.
        acme.State = "old";
        a.Shell.Settings!.Show("general");
        a.Shell.Go("org/silicons");
        await Comes<FrameworkElement>(a, "org-away");
        Assert.Contains("You can chat as always. Changes to Acme have to wait: Silicon Organizations isn’t answering right now.", Words(a.Shell));
        Assert.False(Find<Press>(a.Shell, "new-are-for")!.IsEnabled);
        Assert.False(Find<Press>(a.Shell, "bring:u-heron")!.IsEnabled);
        Proof.Keep(a.Shell, "org-away");
        // Nor does Beetle: what was there is from before.
        a.Town.B.On("GET", "/api/org/silicons", _ => FakeBeetle.Wrong(502, "http_502", "Something went wrong at Beetle."));
        a.Shell.Settings!.Show("general");
        a.Shell.Go("org/silicons");
        await Comes<FrameworkElement>(a, "org-old");
        Assert.NotNull(Find<FrameworkElement>(a.Shell, "org-list"));
        Proof.Keep(a.Shell, "org-old");
    });

    [Fact]
    public void A_silicon_that_was_taken_back_says_so_once_and_kindly() => Inside(async (a, _) =>
    {
        // (The app itself listens to this; a window in a test is told here.)
        Here.Repo.Taken += a.Shell.Taken;
        void Goes(string handle) => Here.Repo.OnFeed(O(("type", "rail.gone"), ("key", "s:" + handle)));
        // One that was removed for everybody, or that nobody talks with now, goes without a word.
        a.Shell.OpenChat("s:pebble.acme");
        a.Town.B.On("GET", "/api/silicons/pebble.acme", _ => FakeBeetle.Wrong(404, "not_found", "There is no such silicon."));
        Goes("ledger.acme");
        Assert.NotNull(a.Shell.Chat);
        Goes("pebble.acme");
        await Until(() => a.Shell.Chat is null, "that the chat is closed");
        await Task.Delay(200);
        Assert.Null(Find<Press>(a.Shell, "taken-ok"));
        a.Shell.OpenChat("s:atlas.acme");
        a.Town.B.On("GET", "/api/silicons/atlas.acme", _ => FakeBeetle.Wrong(403, "no_right", "This silicon isn’t available to you."));
        Goes("atlas.acme");
        await Comes<Press>(a, "taken-ok");
        Assert.Contains("Atlas isn’t available to you any more", Words(a.Shell));
        Assert.Contains("Somebody at Acme changed who can use it. If you still need it, ask an owner or admin.", Words(a.Shell));
        Assert.Null(a.Shell.Chat);
        Proof.Keep(a.Shell, "org-taken");
    });

    [Fact]
    public void Somebody_without_an_organization_has_their_settings_as_before() => With([Ana], async a =>
    {
        await Until(() => Words(a.Shell).Contains("Scout at home"), "the chats");
        a.Shell.Go("settings");
        await Until(() => Sections(a).Count > 0, "the parts");
        Assert.Equal(["general", "notifications", "calls", "storage", "home", "silicons", "widgets", "computer", "account", "devices", "updates", "help"], Sections(a));
        a.Shell.Go("silicon/scout/share");
        await Comes<Box>(a, "share-to");
        Assert.NotNull(Find<Press>(a.Shell, "tab-share"));
        Assert.Null(Find<Press>(a.Shell, "tab-who"));
        Assert.DoesNotContain("Acme", string.Join(' ', Words(a.Shell)));
        Assert.DoesNotContain(a.Town.B.Heard, x => x.Path.StartsWith("/api/org", StringComparison.Ordinal) && !x.Path.StartsWith("/api/orgs", StringComparison.Ordinal));
    }, t => t.B.On("GET", "/api/silicons/scout", O(("handle", "scout"), ("id", "si:scout"), ("displayName", "Scout"), ("role", "custodian"), ("apps", J.Arr()), ("isis", J.Arr()), ("status", O(("state", "running")))))
        .On("GET", "/api/silicons/scout/share", O(("link", J.Null), ("guests", J.Arr()), ("invites", J.Arr()))));
}
