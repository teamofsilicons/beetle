using System.Windows;
using System.Windows.Automation;
using System.Windows.Automation.Peers;
using System.Windows.Automation.Provider;
using System.Windows.Controls;
using Beetle.App.Org;
using Beetle.App.Ui;
using Beetle.App.Views;
using FakeBeetle = Beetle.Core.Tests.FakeBeetle;
using Town = Beetle.Core.Tests.Town;

namespace Beetle.App.Tests;

/// <summary>Running an organization, in Beetle's own window: its people and teams, who is let in, who is signed in, who owns it, what was done in it, and the way out.</summary>
[Faults]
public class OrgRunPageTests : InAcme
{
    private static J Ids(params string[] ids) => J.Texts(ids);
    private static J By(string id) => Acme.People["members"].Items.First(m => m.S("uuid") == "u-" + id);
    private static J Place(string id, string kind, string? app, string seen, bool here = false, string? name = null, bool self = false) => O(("id", id), ("device", O(("kind", kind), ("app", app), ("name", name))), ("since", "2026-12-28T09:00:00Z"), ("last_seen", seen), ("here", here), ("this", self));
    private static bool Sent(Around a, string method, string path) => a.Town.B.Heard.Any(x => x.Request.Method.Method == method && x.Path == path);
    private static J Body(Around a, string method, string path) => a.Town.B.Heard.Last(x => x.Request.Method.Method == method && x.Path == path).Body;
    private static void Read(Around a, params string[] words) { var all = Words(a.Shell); foreach (var w in words) Assert.True(all.Any(x => x.Contains(w, StringComparison.Ordinal)), $"“{w}” isn’t among: {string.Join(" | ", all)}"); }
    /// <summary>A question is asked first, and this is its picture.</summary>
    private static async Task Asked(Around a, string? picture, bool yes, params string[] words)
    {
        var go = await Comes<Press>(a, "confirm-yes");
        Read(a, words);
        if (picture is not null) Proof.Keep(a.Shell, picture);
        if (yes) Press(go); else a.Shell.CloseSheets();
        await Until(() => Find<Press>(a.Shell, "confirm-yes") is null, "that the question is gone");
    }

    private static readonly J Days = J.Arr(Enumerable.Range(0, 30).Select(i => O(("day", new DateOnly(2026, 12, 4).AddDays(i).ToString("yyyy-MM-dd")), ("sent", i % 7 > 4 ? 0 : 8 + i * 13 % 37), ("calls", i % 5 == 0 ? 1 : 0), ("seconds", 240), ("people", 3))));
    private static J Active(string id, string name, int sent, int calls, params string[] on) => O(("uuid", "u-" + id), ("id", $"c:{id}.acme"), ("name", name), ("last_seen", "2026-12-30T10:00:00Z"), ("days", 12), ("sent", sent), ("got", sent), ("calls", calls), ("seconds", calls * 420), ("devices", Ids(on)),
        ("silicons", J.Arr(O(("handle", "pebble.acme"), ("name", "Pebble"), ("sent", sent - 20), ("calls", calls), ("seconds", calls * 420)), O(("handle", "atlas.acme"), ("name", "Atlas"), ("sent", 20), ("calls", 0)))));
    private static readonly J All = O(("people", J.Arr(Active("mila", "Mila Novak", 412, 3, "windows", "iphone"), Active("bo", "Bo Chen", 96, 0, "web"), Active("left", "Kai Lund", 31, 0, "mac"))), ("by_day", Days));

    [Fact]
    public void Its_name_and_photo_are_changed_by_who_may() => Inside(async (a, _) =>
    {
        a.Shell.Go("org/profile");
        var name = await Comes<Box>(a, "org-name");
        Read(a, "Organization id", "It can’t be changed.", "Made on");
        Proof.Keep(a.Shell, "org-profile");
        await Small(a, "org-profile-small");
        name.Focus();
        name.Text = "Acme Studio";
        Find<Press>(a.Shell, "copy-id")!.Focus();
        await Until(() => Sent(a, "PATCH", "/api/org"), "that it was saved");
        Assert.Equal("Acme Studio", Body(a, "PATCH", "/api/org").S("name"));
    }, null, t =>
    {
        var org = O(("org", O(("org_id", "acme"), ("name", "Acme"), ("made_at", "2026-11-03T10:00:00Z"))), ("state", "ok"));
        t.B.On("GET", "/api/org", _ => org).On("PATCH", "/api/org", x => org = org.With("org", org["org"].Merge(x.Body)));
    });

    [Fact]
    public void Somebody_is_found_looked_at_and_changed() => Inside(async (a, _) =>
    {
        a.Shell.Go("org/members");
        await Comes<FrameworkElement>(a, "member:u-mila");
        Read(a, "8 people", "Ana Ruiz (you)", "mila.acme · Support");
        Proof.Keep(a.Shell, "org-members");
        await Small(a, "org-members-small");
        var find = Find<Box>(a.Shell, "members-find")!;
        find.Focus();
        find.Text = "ines";
        await Until(() => Find<FrameworkElement>(a.Shell, "member:u-mila") is null, "only who was looked for");
        Read(a, "1 of 8 people");
        // The field is where the keyboard still is.
        Assert.True(find.IsKeyboardFocused);
        find.Text = "";
        await Comes<FrameworkElement>(a, "member:u-mila");

        Press(Find<Press>(a.Shell, "member:u-mila") ?? Make.Under(Find<FrameworkElement>(a.Shell, "member:u-mila")!).OfType<Press>().First());
        await Comes<FrameworkElement>(a, "person-name");
        Read(a, "Role and teams", "by the team Support", "let in", "By the team Design", "Last 30 days", "Signed in on", "iPhone");
        Assert.Equal("org-members/u-mila", a.Shell.Settings!.At);
        Proof.Keep(a.Shell, "org-person");
        await Small(a, "org-person-small");
        Press(Find<Press>(a.Shell, "take-back:atlas.acme")!);
        await Until(() => Says(a, "Mila Novak can’t use Atlas any more."), "that it was taken back");
        Press(Find<Press>(a.Shell, "person-handle") ?? Make.Under(Find<FrameworkElement>(a.Shell, "person-handle")!).OfType<Press>().First());
        await Comes<Box>(a, "new-handle");
        Proof.Keep(a.Shell, "org-person-handle");
        a.Shell.CloseSheets();
        Press(Find<Press>(a.Shell, "person-remove") ?? Make.Under(Find<FrameworkElement>(a.Shell, "person-remove")!).OfType<Press>().First());
        await Asked(a, "org-person-remove", false, "Remove Mila Novak from Acme?", "Beetle tells Mila Novak that they’re no longer in Acme, but not why, so a word from you helps.");
        Assert.False(Sent(a, "DELETE", "/api/org/members/u-mila"));
        // Back is the list, as it was left.
        Press(Find<Press>(a.Shell, "settings-over")!);
        await Comes<FrameworkElement>(a, "members-find");
    }, null, t =>
    {
        J Uses(string handle, string why) => O(("handle", handle + ".acme"), ("name", char.ToUpperInvariant(handle[0]) + handle[1..]), ("why", why));
        var mila = By("mila").Merge(O(("joined_at", "2026-11-05T10:00:00Z"), ("silicons", J.Arr(Uses("pebble", "team:t2"), Uses("atlas", "person"))), ("rights", O(("home", "team:t1"), ("usage", J.Null), ("configure", J.Null), ("make", "person"))), ("may_sign_out", true),
            ("sign_ins", J.Arr(Place("s1", "windows", "1.5.0", "2026-12-30T10:00:00Z", true), Place("s2", "iphone", "1.5.0", "2026-12-29T10:00:00Z"))), ("activity", O(("people", J.Arr(Active("mila", "Mila Novak", 412, 3, "windows")))))));
        t.B.On("GET", "/api/org/members/u-mila", _ => mila).On("DELETE", "/api/org/members/u-mila/silicons/atlas.acme", _ => { mila = mila.With("silicons", J.Arr(Uses("pebble", "team:t2"))); return O(("silicons", mila["silicons"])); });
    });

    [Fact]
    public void Teams_are_made_looked_at_and_deleted_with_what_follows_said_first() => Inside(async (a, _) =>
    {
        a.Shell.Go("org/teams");
        await Comes<FrameworkElement>(a, "team:t1");
        Read(a, "2 teams", "Design", "Admins can manage teams");
        Proof.Keep(a.Shell, "org-teams");
        await Small(a, "org-teams-small");
        Press(Find<Press>(a.Shell, "new-team")!);
        var name = await Comes<Box>(a, "team-called");
        Assert.False(Find<Press>(a.Shell, "team-save")!.IsEnabled);
        name.Text = "Night shift";
        Assert.True(Find<Press>(a.Shell, "team-save")!.IsEnabled);
        Proof.Keep(a.Shell, "org-team-new");
        a.Shell.CloseSheets();
        a.Shell.Go("org/teams/t1");
        await Comes<FrameworkElement>(a, "team-name");
        Read(a, "2 people", "Bo Chen", "Kim Vale", "Team admin", "Atlas", "Rights to the Home");
        Proof.Keep(a.Shell, "org-team");
        await Small(a, "org-team-small");
        Press(Find<Press>(a.Shell, "team-silicons")!);
        await Comes<Press>(a, "pick-done");
        Read(a, "What can Design use?", "For everyone in Acme");
        Proof.Keep(a.Shell, "org-team-uses");
        a.Shell.CloseSheets();
        var gone = Find<FrameworkElement>(a.Shell, "team-delete")!;
        Press(gone as Press ?? Make.Under(gone).OfType<Press>().First());
        await Asked(a, "org-team-delete", true, "Delete Design?");
        await Until(() => Sent(a, "DELETE", "/api/org/teams/t1"), "that it was deleted");
        await Comes<FrameworkElement>(a, "teams");
    }, null, t =>
    {
        var teams = J.Arr(Acme.Teams["teams"].Items.Select(x => x.S("id") == "t1" ? x.Merge(O(("description", "How it looks and reads."), ("admins", Ids("u-kim")), ("silicons", Ids("atlas.acme")), ("rights", Ids("home")))) : x));
        t.B.On("GET", "/api/org/teams", _ => O(("teams", teams))).On("DELETE", "/api/org/teams/t1", _ => { teams = J.Arr(teams.Items.Skip(1)); return O(("ok", true), ("silicons", Ids("atlas.acme"))); });
    });

    [Fact]
    public void Who_waits_was_invited_or_comes_by_a_link() => Inside(async (a, _) =>
    {
        a.Shell.Go("org/invites");
        await Comes<FrameworkElement>(a, "asked:a1");
        Read(a, "Waiting to be let in", "wants to be noor.acme", "“I work with Dev”", "lee@example.com", "They said no.", "Used 3 of 10");
        Proof.Keep(a.Shell, "org-invites");
        await Small(a, "org-invites-small");
        Press(Find<Press>(a.Shell, "links-over")!);
        Read(a, "Used by as many as it was for");
        // A menu at one of them.
        var more = Find<Press>(a.Shell, "link-more:l1")!;
        Press(more);
        ContextMenu? Its() => Make.Above<ContextMenu>(System.Windows.Input.Keyboard.FocusedElement as DependencyObject);
        await Until(() => Its() is not null, "its menu");
        Assert.Contains("Renew", Its()!.Items.OfType<MenuItem>().Select(Name));
        Its()!.IsOpen = false;
        await Until(() => Its() is null, "that its menu is closed");
        Press(Find<Press>(a.Shell, "yes:a1")!);
        await Until(() => Says(a, "Noor Aziz is in Acme."), "that they are in");
        Assert.Equal("yes", Body(a, "POST", "/api/org/asked/a1").S("answer"));
        await Until(() => Find<FrameworkElement>(a.Shell, "asked:a1") is null, "that nobody waits");
    }, null, t =>
    {
        J Link(string id, string state, string? why, int used) => O(("id", id), ("url", "https://beetle.test/#/org/join/" + id), ("teams", J.Arr(O(("id", "t1"), ("name", "Design")))), ("by", O(("uuid", "u-work"), ("name", "Ana Ruiz"))), ("used", used), ("max", 10), ("ask", true), ("ends_at", "2027-06-01T10:00:00Z"), ("state", state), ("why", why));
        var asked = J.Arr(O(("id", "a1"), ("who", O(("id", "c:noor"), ("name", "Noor Aziz"))), ("handle", "noor"), ("teams", J.Arr(O(("id", "t1"), ("name", "Design")))), ("note", "I work with Dev")));
        t.B.On("GET", "/api/org/invites", _ => O(("asked", asked), ("links", J.Arr(Link("l1", "on", null, 3), Link("l2", "over", "used_up", 10))),
            ("invites", J.Arr(O(("id", "i1"), ("to", "lee@example.com"), ("handle", "lee"), ("org_id", "acme"), ("status", "pending"), ("ends_at", "2027-06-01T12:00:00Z"), ("url", "https://beetle.test/#/org/invite/i1"), ("by", O(("name", "Ana Ruiz")))), O(("id", "i2"), ("to", "c:kit"), ("handle", "kit"), ("org_id", "acme"), ("status", "declined"))))))
            .On("POST", "/api/org/asked/a1", _ => { asked = J.Arr(); return O(("ok", true), ("joined", true)); });
    });

    [Fact]
    public void Guests_stand_under_the_silicon_they_talk_to() => Inside(async (a, _) =>
    {
        a.Shell.Go("org/guests");
        await Comes<FrameworkElement>(a, "guest:c:sam");
        Read(a, "Who can let guests in", "Sam Okoye", "Pebble");
        Proof.Keep(a.Shell, "org-guests");
        await Small(a, "org-guests-small");
        Press(Find<Press>(a.Shell, "guest-out:c:sam")!);
        await Asked(a, null, true, "Sam Okoye can’t talk to Pebble any more.");
        await Comes<FrameworkElement>(a, "no-guests");
        Proof.Keep(a.Shell, "org-guests-none");
    }, null, t =>
    {
        var all = J.Arr(O(("id", "c:sam"), ("name", "Sam Okoye"), ("silicon", O(("handle", "pebble.acme"), ("name", "Pebble"))), ("by", O(("uuid", "u-dev"), ("name", "Dev Marlow"))), ("since", "2026-12-20T10:00:00Z")));
        t.B.On("GET", "/api/org/guests", _ => O(("guests", all))).On("DELETE", "/api/silicons/pebble.acme/share/guests/*", _ => { all = J.Arr(); return O(("ok", true)); });
    });

    [Fact]
    public void Who_is_signed_in_can_be_signed_out_but_not_this_PC() => Inside(async (a, _) =>
    {
        a.Shell.Go("org/security");
        await Comes<FrameworkElement>(a, "signed-in:b");
        Read(a, "This PC", "Chrome on Mac", "Which apps people may use", "Sign everyone out…");
        Assert.Null(Find<Press>(a.Shell, "out:a"));
        Assert.NotNull(Find<Press>(a.Shell, "out:b"));
        // One's own others are signed out one by one.
        Assert.Null(Find<Press>(a.Shell, "out-all:u-work"));
        Proof.Keep(a.Shell, "org-security");
        await Small(a, "org-security-small");
        Press(Find<Press>(a.Shell, "out-all:u-mila")!);
        await Asked(a, "org-sign-out-all", true, "Sign Mila Novak out everywhere?", "To keep Mila Novak out, remove Mila Novak from Acme.");
        await Until(() => Sent(a, "DELETE", "/api/org/members/u-mila/sign-ins"), "that it was done");
    }, null, t =>
    {
        J Who(string id, params J[] items) => By(id).Merge(O(("may_sign_out", true), ("items", J.Arr(items))));
        t.B.On("GET", "/api/org/sign-ins", O(("people", J.Arr(Who("work", Place("a", "windows", "1.5.0", "2027-01-02T10:00:00Z", true, null, true), Place("b", "web", null, "2026-12-30T10:00:00Z", false, "Chrome on Mac")), Who("mila", Place("c", "iphone", "1.5.0", "2026-12-30T10:00:00Z", true), Place("d", "android", "1.14.0", "2026-12-12T10:00:00Z"))))))
            .On("GET", "/api/org", O(("org", O(("org_id", "acme"), ("name", "Acme"))), ("state", "ok"), ("apps_url", "https://organizations.test/acme/apps"))).On("DELETE", "/api/org/members/u-mila/sign-ins", O(("ok", true), ("ended", 2)));
    });

    [Fact]
    public void Owners_offer_ask_and_vote() => Inside(async (a, _) =>
    {
        a.Shell.Go("org/owners");
        await Comes<FrameworkElement>(a, "owners");
        Read(a, "3 owners", "Ana Ruiz (you)", "A vote is on", "A vote about Cy Park", "Dev Marlow asked to remove Cy Park as an owner. 1 of 2 said yes, 2 have to.", "Theo Park", "Nothing changes until they say yes.");
        Proof.Keep(a.Shell, "org-owners");
        await Small(a, "org-owners-small");
        Press(Find<Press>(a.Shell, "vote-on:u-dev")!);
        await Comes<Press>(a, "ask-vote");
        Read(a, "Ask the owners to remove Dev Marlow as an owner?", "Nothing changes before that.");
        Proof.Keep(a.Shell, "org-vote-ask");
        a.Shell.CloseSheets();
        Press(Find<Press>(a.Shell, "offer")!);
        await Comes<Press>(a, "pick-done");
        // Nobody who owns it, and nobody who was asked already.
        Assert.Null(Find<Press>(a.Shell, "pick:u-theo"));
        Assert.Null(Find<Press>(a.Shell, "pick:u-dev"));
        Assert.NotNull(Find<Press>(a.Shell, "pick:u-mila"));
        Proof.Keep(a.Shell, "org-offer");
        a.Shell.CloseSheets();
        Press(Find<Press>(a.Shell, "vote-no")!);
        await Until(() => Says(a, "You said no."), "what they said");
        Assert.Equal("no", Body(a, "POST", "/api/org/owners").S("do"));
    }, null, t =>
    {
        var vote = O(("id", "v1"), ("about", By("cy")), ("by", By("dev")), ("yes", Ids("u-dev")), ("no", Ids()), ("needed", 2), ("of", 2), ("ends_at", "2027-01-09T12:00:00Z"));
        t.B.On("GET", "/api/org/owners", _ => Now()).On("POST", "/api/org/owners", _ => { vote = vote.With("no", Ids("u-work")); return Now(); });
        J Now() => O(("owners", J.Arr(By("work"), By("dev"), By("cy"))), ("offers", J.Arr(O(("id", "o1"), ("to", By("theo")), ("by", By("dev")), ("at", "2027-01-01T10:00:00Z")))), ("votes", J.Arr(vote)));
    });

    [Fact]
    public void Who_is_offered_ownership_says_yes_or_no_and_sees_nothing_else() => Inside(async (a, _) =>
    {
        a.Shell.Go("org/owners");
        await Comes<FrameworkElement>(a, "offer:o1");
        Read(a, "Dev Marlow", "Become an owner", "Decline");
        Assert.Null(Find<FrameworkElement>(a.Shell, "owners"));
        Assert.Contains("org-owners", Sections(a));
        Proof.Keep(a.Shell, "org-offered");
    }, x => (x.Role, x.May) = ("member", Acme.AsMember), t => t.B.On("GET", "/api/org/owners", O(("owners", J.Arr()), ("offers", J.Arr(O(("id", "o1"), ("by", By("dev")), ("mine", true)))))));

    [Fact]
    public void Leaving_takes_the_own_handle_and_a_last_owner_hands_it_on_first() => Inside(async (a, _) =>
    {
        a.Shell.Go("org/leave");
        await Comes<Press>(a, "to-owners");
        Read(a, "Acme needs an owner", "Hand it on first, then you can leave.");
        Proof.Keep(a.Shell, "org-leave-last");
        a.Town.B.On("GET", "/api/org/owners", O(("owners", J.Arr(By("work"), By("dev")))));
        a.Shell.Settings!.Show("general");
        a.Shell.Go("org/leave");
        var typed = await Comes<Box>(a, "leave-typed");
        Read(a, "Leave Acme?", "ana.acme can’t come back: if you join again, you get a new id.");
        typed.Text = "ann";
        Assert.False(Find<Press>(a.Shell, "leave")!.IsEnabled);
        typed.Text = "ana";
        Assert.True(Find<Press>(a.Shell, "leave")!.IsEnabled);
        Proof.Keep(a.Shell, "org-leave");
        await Small(a, "org-leave-small");
        // (It is gone from this PC, and nobody is signed in any more.)
        Press(Find<Press>(a.Shell, "leave")!);
        await Until(() => a.Accounts.All.Count == 0, "that they left");
        Assert.Equal("ana", Body(a, "POST", "/api/org/leave").S("handle"));
        // They wanted that: it is said, and not as something that went wrong.
        var said = await Comes<TextBlock>(a, "sign-in-said");
        Assert.StartsWith("You left Acme.", said.Text);
        Assert.Same(Skin.Second, said.Foreground);
        Proof.Keep(a.Shell, "org-left");
    }, null, t => t.B.On("GET", "/api/org/owners", O(("owners", J.Arr(By("work"))))).On("POST", "/api/org/leave", O(("ok", true))));

    [Fact]
    public void Activity_says_when_and_how_much_and_what_changed() => Inside(async (a, _) =>
    {
        a.Shell.Go("org/activity");
        await Comes<FrameworkElement>(a, "active");
        Read(a, "3 people were here", "Mila Novak", "Not in Acme any more", "What changed", "Dev Marlow let Sam Okoye use Pebble.", "This shows when and how much, not what was said.");
        Proof.Keep(a.Shell, "org-activity");
        await Small(a, "org-activity-small");
        // A day is said under the keyboard as under the pointer.
        var bars = Find<FrameworkElement>(a.Shell, "day-bars")!;
        bars.Focus();
        bars.RaiseEvent(new System.Windows.Input.KeyEventArgs(System.Windows.Input.Keyboard.PrimaryDevice, PresentationSource.FromVisual(bars)!, 0, System.Windows.Input.Key.Home) { RoutedEvent = UIElement.KeyDownEvent });
        Assert.Equal("Friday 4 December: 8 messages, 1 call, 4 min", ((IValueProvider)UIElementAutomationPeer.CreatePeerForElement(bars).GetPattern(PatternInterface.Value)).Value.Split(", 2026").First());
        Proof.Keep(a.Shell, "org-activity-day");
        // Somebody joins meanwhile, and the page is drawn again: they stay at their day.
        Make.Above<OrgView>(bars)!.Now();
        a.Shell.UpdateLayout();
        var again = Find<FrameworkElement>(a.Shell, "day-bars")!;
        Assert.NotSame(bars, again);
        Assert.True(again.IsKeyboardFocused);
        Assert.StartsWith("Friday 4 December", ((IValueProvider)UIElementAutomationPeer.CreatePeerForElement(again).GetPattern(PatternInterface.Value)).Value, StringComparison.Ordinal);
        Press(Find<Press>(a.Shell, "log-more")!);
        await Until(() => Says(a, "Ana Ruiz made Acme."), "the lines from before");
        a.Shell.Go("org/activity/u-mila");
        await Comes<FrameworkElement>(a, "by-silicon");
        Assert.Contains(a.Town.B.Heard, x => x.Path.StartsWith("/api/org/activity?", StringComparison.Ordinal) && x.Path.Contains("person=u-mila", StringComparison.Ordinal));
        Proof.Keep(a.Shell, "org-activity-one");
        // What its admins see of oneself is the same page, with oneself alone.
        a.Shell.Go("settings/privacy");
        await Until(() => Says(a, "What Acme’s admins see about you"), "one's own page");
        await Comes<FrameworkElement>(a, "day-chart");
        Proof.Keep(a.Shell, "privacy");
        await Small(a, "privacy-small");
    }, null, t => t.B.On("GET", "/api/org/activity?*", x => x.Path.Contains("person=", StringComparison.Ordinal) ? All.With("people", J.Arr(All["people"][0])) : All)
        .On("GET", "/api/org/log*", x => x.Path.Contains("before=", StringComparison.Ordinal) ? O(("items", J.Arr(O(("id", "l9"), ("at", "2026-11-03T10:00:00Z"), ("text", "Ana Ruiz made Acme.")))), ("before", J.Null))
            : O(("items", J.Arr(O(("id", "l1"), ("at", "2027-01-02T09:12:00Z"), ("text", "Dev Marlow let Sam Okoye use Pebble.")), O(("id", "l2"), ("at", "2027-01-02T08:40:00Z"), ("text", "Mila Novak made Quill.")), O(("id", "l3"), ("at", "2026-12-30T16:05:00Z"), ("text", "Cy Park made Kim Vale a team admin of Design.")))), ("before", "2026-12/3"))));

    /// <summary>Its organization doesn't allow an app Beetle needs: one page says so, and goes by itself once it is allowed.</summary>
    [Fact]
    public void An_account_that_is_blocked_says_why_and_goes_on_by_itself() => Inside(async (a, acme) =>
    {
        a.Shell.OpenChat("s:pebble.acme");
        acme.State = "blocked";
        a.Town.Device = O(("accounts", J.Arr(O(("account", O(("id", "c:ana.acme"), ("uuid", "u-work"))), ("state", "blocked"), ("why", "Silicon DM")))));
        await a.Feed.Send(O(("type", "account.gone"), ("for", "c:ana.acme"), ("why", "blocked")));
        await Comes<Press>(a, "blocked-again");
        await Until(() => Says(a, "Acme hasn’t allowed Silicon DM, and Beetle needs it. An owner or admin can turn it on."), "which app it is");
        Read(a, "Beetle can’t open Acme yet");
        Assert.Null(Find<Press>(a.Shell, "begin-close"));
        Proof.Keep(a.Shell, "org-blocked");
        await Small(a, "org-blocked-small");
        // Nothing else of it opens meanwhile.
        a.Shell.Go("org/members");
        Assert.NotNull(Find<Press>(a.Shell, "blocked-again"));
        Press(Find<Press>(a.Shell, "blocked-again")!);
        await Until(() => Says(a, "Acme still hasn’t allowed it."), "that it still isn't");
        acme.State = "ok";
        a.Town.Device = O(("accounts", J.Arr(O(("account", O(("id", "c:ana.acme"), ("uuid", "u-work"))), ("state", "ok")))));
        Press(Find<Press>(a.Shell, "blocked-again")!);
        await Until(() => Find<Press>(a.Shell, "blocked-again") is null, "that the page is gone");
        Assert.Single(a.Accounts.All);
    });
}
