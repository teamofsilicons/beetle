using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls.Primitives;
using Beetle.App.Ui;
using Beetle.App.Views;
using Town = Beetle.Core.Tests.Town;

namespace Beetle.App.Tests;

/// <summary>Mute and quiet hours of each account in Settings → Notifications, and a call for one that isn't to ring.</summary>
[Faults]
public class LoudTests : InTown
{
    private static J O(params (string, J?)[] f) => J.Obj(f);
    private static void Turn(Around a, string id) { var s = Find<ToggleButton>(a.Shell, id)!; s.IsChecked = s.IsChecked != true; Press(s); }
    private static bool Says(Around a, string words) => Words(a.Shell).Any(w => w.Contains(words, StringComparison.Ordinal));

    [Fact]
    public void Each_account_has_its_own_mute_and_quiet_hours()
    {
        Dictionary<string, J> kept = [];
        J Of(string who) => kept.GetValueOrDefault(who) ?? O(("mute", J.Null), ("quiet", J.Null));
        With([Work, Ana], async a =>
        {
            await Until(() => Here.Repo.Me is not null, "who it is");
            a.Shell.Go("settings/notifications");
            await Comes<FrameworkElement>(a, "loud-quiet");
            Assert.True(Says(a, "Nothing shows and nothing sounds. Messages are only counted."));
            Assert.Null(Find<FrameworkElement>(a.Shell, "loud-from"));
            Turn(a, "loud-quiet");
            await Comes<FrameworkElement>(a, "loud-from");
            await Until(() => kept.ContainsKey("c:ana.acme"), "that it was kept");
            Assert.Equal(("22:00", "07:00", 7), (Of("c:ana.acme")["quiet"].S("from"), Of("c:ana.acme")["quiet"].S("to"), Of("c:ana.acme")["quiet"]["days"].Items.Count));
            Assert.True(Says(a, "A night belongs to the day it begins on."));
            // A day off, and the keyboard stays where it was.
            Find<Press>(a.Shell, "loud-day:7")!.Focus();
            Press(Find<Press>(a.Shell, "loud-day:7")!);
            await Until(() => Of("c:ana.acme")["quiet"]["days"].Items.Count == 6, "six days");
            await Until(() => Find<Press>(a.Shell, "loud-day:7")?.IsKeyboardFocused == true, "the keyboard on the day");
            Assert.Equal("Not chosen", AutomationProperties.GetItemStatus(Find<Press>(a.Shell, "loud-day:7")!));
            Find<FrameworkElement>(a.Shell, "loud-quiet")!.BringIntoView();
            await Task.Delay(100);
            Proof.Keep(a.Shell, "loud");
            await Small(a, "loud-small");

            // The other one has its own, and it is another.
            var other = await Comes<FrameworkElement>(a, "loud-of:" + Here.Accounts.Find("c:ana")!.Places.Account);
            await Until(() => Says(a, "Tells you everything"), "how loud the other is");
            other.BringIntoView();
            Press(other as Press ?? Make.Under(other).OfType<Press>().First());
            var done = await Comes<Press>(a, "loud-done");
            Assert.True(Says(a, "ana, on every device you use it on."));
            Proof.Keep(a.Shell, "loud-other");
            Press(done);
            Assert.False(kept.ContainsKey("c:ana"));
        }, t => t.B.On("GET", "/api/notify", x => Of(t.By(x)!)).On("PUT", "/api/notify", x => kept[t.By(x)!] = Of(t.By(x)!).Merge(x.Body)));
    }

    /// <summary>Muted without its calls: no window comes for one of them, and one comes once that account is in use.</summary>
    [Fact]
    public void A_call_for_a_muted_account_brings_no_window() => With([Ana, Work], async a =>
    {
        await Until(() => Here.Repo.Me is not null && a.Town.Feeds.ContainsKey("c:ana"), "the feed");
        var (ana, work) = (a.Of(Ana), a.Of(Work));
        ana.Repo.OnFeed(O(("type", "attention"), ("for", "c:ana.acme"), ("how", "quiet"), ("rings", false)));
        ana.Repo.OnFeed(O(("type", "call.ring"), ("for", "c:ana.acme"), ("call", O(("ringid", "r1"), ("invitation", "i1"), ("expires_in_ms", 30_000), ("from", O(("id", "si:scout"), ("name", "Scout")))))));
        Assert.Single(Here.Calls.Rings);
        Assert.Null(CallWindow.Now);
        ana.Repo.OnFeed(O(("type", "attention"), ("for", "c:ana.acme"), ("how", "aloud"), ("rings", true)));
        Here.Calls.Front(work);
        await Until(() => CallWindow.Now is not null, "its window");
        Here.Calls.Decline("r1");
    });
}
