using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls.Primitives;
using Beetle.App.Ui;
using Beetle.App.Views;
using Town = Beetle.Core.Tests.Town;

namespace Beetle.App.Tests;

/// <summary>The card that asks whether it may be counted how somebody uses Beetle, and its rows in Settings.</summary>
[Faults]
public class CountTests : InAcme
{
    private static J How(string? card, bool on, string? settled = null) => O(("card", card), ("counting", on), ("on", on), ("settled", settled), ("words", 1), ("text", O(
        ("card", card is null ? J.Null : O(("title", "Help us make Beetle better?"), ("text", "With your OK, Beetle tells us how you use it: which parts, on what device, and what breaks. Never what’s in your chats, calls or files. You can change your mind any time in Settings."), ("yes", "Yes, that’s OK"), ("no", "No thanks"),
            ("more", O(("text", "What we’d see"), ("link", "/privacy#counting"))), ("spoken", O(("yes", "Yes, that’s OK, share how I use Beetle"), ("no", "No thanks, don’t share how I use Beetle"), ("more", "What we’d see, on our privacy page"))), ("said", O(("yes", "Thank you. You can turn it off any time in Settings."), ("no", "OK, it stays off. We won’t ask again."))))),
        ("settings", O(("title", "Share how I use Beetle"), ("about", "Which parts, on what device, and what breaks, so we know what to fix. Never what’s in your chats, calls or files."), ("more", O(("text", "What we see"), ("link", "/privacy#counting"))), ("organization", "Your organization turned this off for everyone."),
            ("copy", O(("title", "Get a copy"), ("about", "Everything we have about how you use Beetle, as a file."))), ("remove", O(("title", "Delete what we have"), ("about", on ? "It starts over after that. To stop it, turn it off above." : "It’s off, so nothing new is added."), ("ask", "Delete what we have about how you use Beetle?"), ("yes", "Delete it"), ("no", "Keep it"), ("done", "We’re deleting it. That can take a few days."))), ("on", "Thank you."), ("off", "It’s off. We’re deleting what we had."))))));

    [Fact]
    public void The_card_asks_in_the_list_and_goes_with_an_answer()
    {
        var now = How("ask", false);
        With([Ana], async a =>
        {
            Here.Hub.Measure.Begin();
            var (no, yes) = (await Comes<Press>(a, "count-no"), Find<Press>(a.Shell, "count-yes")!);
            a.Shell.UpdateLayout();
            // Both of one size, the no first, and neither stands out.
            Assert.Equal((no.ActualWidth, no.ActualHeight), (yes.ActualWidth, yes.ActualHeight));
            Assert.Equal(no.Background?.ToString(), yes.Background?.ToString());
            Assert.True(no.TranslatePoint(new(), a.Shell).X < yes.TranslatePoint(new(), a.Shell).X);
            Assert.Equal("No thanks, don’t share how I use Beetle", AutomationProperties.GetName(no));
            // All of both words can be read.
            foreach (var t in Make.Under(a.Shell).OfType<CountCard>().SelectMany(Make.Under).OfType<System.Windows.Controls.TextBlock>()) Assert.True(t.ActualWidth + 0.5 >= t.DesiredSize.Width - t.Margin.Left - t.Margin.Right, Make.WordsOf(t));
            Assert.False(Make.Under(a.Shell).OfType<CountCard>().Single().IsKeyboardFocusWithin);
            Assert.True(Make.Under(a.Shell).OfType<CountCard>().Single().Before(a.Shell));
            Proof.Keep(a.Shell, "count-card");
            await Small(a, "count-card-small");
            // Under Settings it isn't before their eyes.
            a.Shell.Go("settings/help");
            a.Shell.UpdateLayout();
            Assert.False(Make.Under(a.Shell).OfType<CountCard>().Single().Before(a.Shell));
            a.Shell.CloseSettings();
            Press(no);
            await Until(() => Find<FrameworkElement>(a.Shell, "count-said") is not null, "what it did");
            Assert.Null(Find<Press>(a.Shell, "count-no"));
            Assert.Contains("OK, it stays off. We won’t ask again.", Words(a.Shell));
            Proof.Keep(a.Shell, "count-said");
        }, t => t.B.On("GET", "/api/measure*", _ => now).On("PUT", "/api/measure", x => now = How(null, x.Body.S("answer") == "yes")));
    }

    [Fact]
    public void Settings_has_the_switch_a_copy_and_deleting()
    {
        var now = How(null, true);
        With([Ana], async a =>
        {
            a.Shell.Go("settings/privacy");
            var s = await Comes<ToggleButton>(a, "count-switch");
            Assert.True(s.IsChecked);
            Proof.Keep(a.Shell, "count-settings");
            await Small(a, "count-settings-small");
            s.IsChecked = false;
            Press(s);
            await Until(() => Words(a.Shell).Contains("It’s off, so nothing new is added."), "that it is off");
            var gone = Find<FrameworkElement>(a.Shell, "count-remove")!;
            Press(gone as Press ?? Make.Under(gone).OfType<Press>().First());
            await Comes<Press>(a, "confirm-yes");
            Assert.Contains("Keep it", Words(a.Shell));
            Proof.Keep(a.Shell, "count-remove");
            Press(Find<Press>(a.Shell, "confirm-yes")!);
            await Until(() => a.Town.Of("/api/measure").Any(x => x.Method == "DELETE"), "that it was sent");
        }, t => t.B.On("GET", "/api/measure*", _ => now).On("PUT", "/api/measure", x => now = How(null, x.Body.S("answer") == "yes")).On("DELETE", "/api/measure*", _ => now));
    }

    [Fact]
    public void An_organization_that_turned_it_off_leaves_nothing_to_press() => With([Ana], async a =>
    {
        a.Shell.Go("settings/privacy");
        var s = await Comes<ToggleButton>(a, "count-switch");
        Assert.Equal((false, false), (s.IsChecked == true, s.IsEnabled));
        Assert.Contains("Your organization turned this off for everyone.", Words(a.Shell));
        Proof.Keep(a.Shell, "count-settings-org");
    }, t => t.B.On("GET", "/api/measure*", How(null, false, "organization")));

    [Fact]
    public void Its_owner_turns_it_off_for_everyone()
    {
        J For(bool on) => O(("on", on), ("here", true), ("text", O(("title", "Let people here share how they use Beetle"), ("about", "Which parts, on what device, and what breaks, so we know what to fix. Never what’s in chats, calls or files. It’s for Beetle’s team, and separate from your Activity page. Everyone can turn it off for themself."), ("more", O(("text", "What we see"), ("link", "/privacy#counting"))), ("on", "Thank you. It’s up to each person again."), ("off", "It’s off for everyone here. We’re deleting what we had."))));
        var now = For(true);
        Inside(async (a, acme) =>
        {
            a.Shell.Go("org/profile");
            var s = await Comes<ToggleButton>(a, "count-org-switch");
            Assert.True(s.IsChecked);
            Proof.Keep(a.Shell, "count-org");
            s.IsChecked = false;
            Press(s);
            await Until(() => a.Town.Of("/api/measure/organization").Any(x => x.Method == "PUT"), "that it was sent");
            Assert.False(a.Town.Of("/api/measure/organization").Last(x => x.Method == "PUT").Body.B("on"));
        }, null, t => t.B.On("GET", "/api/measure/organization", _ => now).On("PUT", "/api/measure/organization", x => now = For(x.Body.B("on"))));
    }
}
