using System.Diagnostics;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Media;
using Beetle.App.Ui;
using Beetle.App.Views;
using FakeBeetle = Beetle.Core.Tests.FakeBeetle;
using Town = Beetle.Core.Tests.Town;

namespace Beetle.App.Tests;

/// <summary>Several accounts on one PC, in Beetle's own window: which one it is, switching, and what reaches one that isn't in use.</summary>
[Faults]
public class AccountsTests : InTown
{
    [Fact]
    public void Somebody_with_one_account_sees_what_they_saw_before() => With([Ana], async a =>
    {
        await Until(() => Words(a.Shell).Contains("Scout at home"), "the chats");
        var words = Words(a.Shell);
        Assert.Contains("Beetle", words);
        Assert.DoesNotContain("Individual", words);
        Assert.Equal("Beetle", a.Shell.Title);
        Press(Find<Press>(a.Shell, "me")!);
        Assert.Equal(["ana, in use", "Add an account…", "Settings", "Sign out"], Menu(a).Select(Name));
        Find<FootPanel>(a.Shell, "foot")!.Opened!.IsOpen = false;
        Proof.Keep(a.Shell, "accounts-one");
    });

    [Fact]
    public void Another_account_is_shown_at_once_with_its_own_chats_and_what_was_being_written_waits() => With([Ana, Work], async a =>
    {
        var (shell, ana, work) = (a.Shell, a.Of(Ana), a.Of(Work));
        await Until(() => Words(shell).Contains("Scout at home") && work.Repo.Items.Count == 2, "both lists");
        shell.OpenChat("s:scout");
        await Until(() => Find<Box>(shell, "composer") is not null, "the chat");
        Find<Box>(shell, "composer")!.Text = "Half a thou";
        Assert.Same(ana, Here.Hub);

        var w = Stopwatch.StartNew();
        a.Accounts.Use(work);
        shell.UpdateLayout();
        var took = w.ElapsedMilliseconds;
        Proof.Note("Switching to another account, until it is drawn", $"{took} ms");
        // Nothing was waited for: this is what was known.
        var words = Words(shell);
        Assert.Contains("Scout at work", words);
        Assert.Contains("Acme", words);
        Assert.DoesNotContain("Scout at home", words);
        Assert.DoesNotContain("Bo", words);
        Assert.DoesNotContain("Beetle", words);
        Assert.DoesNotContain(Make.Under(shell).OfType<Box>(), b => b.Text == "Half a thou");
        // The same silicon, in this account: another chat, with nothing written in it.
        shell.OpenChat("s:scout");
        await Until(() => Find<Box>(shell, "composer") is not null, "its chat");
        Assert.Equal("", Find<Box>(shell, "composer")!.Text);
        await Task.Delay(200);
        Proof.Keep(shell, "accounts-work");

        // Changing accounts opens no chat, so that nothing is read by it. What was being written waits in its chat.
        a.Accounts.Use(ana);
        shell.UpdateLayout();
        Assert.Null(Find<Box>(shell, "composer"));
        shell.OpenChat("s:scout");
        await Until(() => Find<Box>(shell, "composer")?.Text == "Half a thou", "what was being written");
        Assert.Contains("Scout at home", Words(shell));
        Assert.True(took < 1000, $"It took {took} ms.");
    });

    [Fact]
    public void The_menu_says_each_account_apart_and_switches() => With([Ana, Work], async a =>
    {
        var work = a.Of(Work);
        await Until(() => work.Repo.Items.Count == 2, "the other list");
        await Until(() => Find<Press>(a.Shell, "me") is { } b && AutomationProperties.GetName(b).Contains("4 unread in other accounts", StringComparison.Ordinal), "the dot for what is unread there");
        Press(Find<Press>(a.Shell, "me")!);
        var foot = Find<FootPanel>(a.Shell, "foot")!;
        Assert.Equal(["ana, c:ana, Individual, in use", "Acme, c:ana.acme, 4 unread", "Add an account…", "Mute this account…", "Settings", "Sign out of this account", "Sign out of all"], Menu(a).Select(Name));
        Assert.Equal([true, false], Menu(a).Take(2).Select(i => i.IsChecked));
        Assert.Equal("Ctrl+Alt+2", Menu(a)[1].InputGestureText);
        await Task.Delay(200);
        if (PresentationSource.FromVisual(foot.Opened!) is not null) Keep(foot.Opened!, "accounts-menu");
        var other = Menu(a)[1];
        foot.Opened!.IsOpen = false;
        Press(other);
        Assert.Same(work, Here.Hub);
        await Until(() => Find<Press>(a.Shell, "me") is { } b && AutomationProperties.GetName(b) == "ana.acme, Acme. Accounts and settings", "who one is now");
        Assert.Equal("(4) Acme · Beetle", a.Shell.Title);
    });

    [Fact]
    public void A_call_for_another_account_says_which_and_answering_goes_there() => With([Ana, Work], async a =>
    {
        await Until(() => a.Town.Feeds.ContainsKey("c:ana"), "the feed");
        await a.Feed.Opened;
        await a.Feed.Send(J.Obj(("type", "call.ring"), ("for", "c:ana.acme"), ("call", J.Obj(("ringid", "r1"), ("invitation", "i1"), ("expires_in_ms", 30_000), ("from", J.Obj(("id", "si:pebble"), ("name", "Pebble"), ("kind", "silicon")))))));
        await Until(() => CallWindow.Now is { } w && Words(w).Contains("Pebble · Acme"), "who calls, and where: " + (CallWindow.Now is { } n ? string.Join("|", Words(n)) : "no window"));
        Proof.Keep(CallWindow.Now!, "accounts-ring");
        Assert.Same(a.Of(Ana), Here.Hub);
        // (That they are recorded was agreed to: another test asks.)
        (a.Of(Work).Prefs["call_notice"], a.Of(Work).Prefs["call_notice_by"]) = (CallNotice.Today, a.Of(Work).Session.Current!.Name!);
        Press(Find<Press>(CallWindow.Now!, "call-answer")!);
        Assert.Same(a.Of(Work), Here.Hub);
    });

    [Fact]
    public void One_that_ended_is_said_and_the_other_stays() => With([Ana, Work], async a =>
    {
        await Until(() => a.Town.Feeds.ContainsKey("c:ana") && a.Of(Work).Repo.Loaded, "the feed");
        await a.Feed.Opened;
        await a.Feed.Send(J.Obj(("type", "account.gone"), ("for", "c:ana.acme"), ("why", "removed"), ("name", "Acme")));
        await Until(() => Words(a.Shell).Contains("You’re no longer in Acme"), "that it is over");
        Proof.Keep(a.Shell, "accounts-removed");
        Assert.Equal(["c:ana"], a.Accounts.All.Select(h => h.Session.Current!.AccountId));
        Assert.Contains("Scout at home", Words(a.Shell));
        Assert.Empty(a.Accounts.Ended);
    });

    [Fact]
    public void Adding_an_account_offers_the_organizations_they_are_in() => With([Ana], async a =>
    {
        a.Town.Device = J.Obj(("accounts", J.Arr()), ("orgs", J.Arr([J.Obj(("org_id", "globex"), ("name", "Globex"), ("role", "member"), ("work_account", J.Obj(("id", "c:ana.globex"))))])), ("individual", J.Obj(("id", "c:ana"))));
        AccountsHere.Add();
        await Until(() => Find<FrameworkElement>(a.Shell, "org:globex") is not null, "their organization");
        var words = Words(a.Shell);
        Assert.Contains("Add an account", words);
        Assert.Contains("ana.globex · Member", words);
        Assert.Contains("Another Silicon Account", words);
        // They are in their own already.
        Assert.DoesNotContain("Your individual account", words);
        Proof.Keep(a.Shell, "accounts-add");
        // A link that is none says so; one to an organization opens.
        Find<Box>(a.Shell, "join-link")!.Text = "hello";
        Press(Find<Press>(a.Shell, "join-link-open")!);
        Assert.Contains("That isn’t an invitation to Beetle.", Words(a.Shell));
        a.Town.B.On("GET", "/api/org-links/abcdef1234", _ => FakeBeetle.Wrong(410, "link_over", "This link doesn’t work any more."));
        Find<Box>(a.Shell, "join-link")!.Text = Town.At + "/#/org/join/abcdef1234";
        await Until(() => Words(a.Shell).Contains("This link doesn’t work any more"), "its page");
        Press(Find<Press>(a.Shell, "begin-close")!);
        Assert.Null(a.Shell.Begun);
        Assert.Contains("Scout at home", Words(a.Shell));
    });

    [Fact]
    public void With_nobody_signed_in_there_is_the_way_to_sign_in() => With([], async a =>
    {
        // (No sign-in at all: the stage puts one there when nobody is named.)
        await a.Accounts.SignOutAll();
        await Until(() => Find<Press>(a.Shell, "sign-in") is not null, "the way to sign in");
        Assert.DoesNotContain("Scout at home", Words(a.Shell));
        Proof.Keep(a.Shell, "accounts-none");
    });
}
