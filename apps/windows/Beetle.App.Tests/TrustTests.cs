using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using Beetle.App.Talk;
using Beetle.App.Ui;
using Beetle.App.Views;
using FakeBeetle = Beetle.Core.Tests.FakeBeetle;
using Town = Beetle.Core.Tests.Town;

namespace Beetle.App.Tests;

/// <summary>What has to be settled before Beetle opens, reports, blocking and one's data, in the words Beetle's server says (fixtures/trust.json, recorded from the stand-in).</summary>
[Faults]
public class TrustTests : InAcme
{
    private static readonly J Said = J.Parse(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "fixtures", "trust.json")))!;

    /// <summary>How somebody stands, as the server would answer. Until they are through, everything else is refused.</summary>
    private sealed class Stand
    {
        public J Now;
        public J Blocked = J.Arr();
        public Stand(Town t, string state)
        {
            Now = Said[state];
            t.More = _ => O(("trust", O(("state", Now["state"]), ("next", Now["next"]), ("must", Now["must"]))));
            var acts = Said[state == "settled" ? "acts" : "pause"] is { IsObject: true } a && a.Has("items") ? a : O(("items", J.Arr(Said["pause"].With("id", Now["act"]))));
            t.B.On("GET", "/api/trust", _ => Now).On("GET", "/api/trust/acts", _ => acts).On("GET", "/api/reports", Said["reports"]).On("POST", "/api/trust/seen", _ => Now = Now.With("coming", J.Null).With("remind", J.Null).With("news", O(("reports", 0), ("acts", 0))))
                .On("GET", "/api/rail", x => Now.B("must") ? FakeBeetle.Wrong(403, "agree_first", "First a step.") : O(("dm", true), ("items", J.Arr(t.List(t.By(x)!)))))
                .On("GET", "/api/feed", x => Now.B("must") ? FakeBeetle.Wrong(403, "agree_first", "First a step.") : t.Feeds[t.By(x)!] = new FakeBeetle.Pipe())
                .On("GET", "/api/blocks", _ => Said["blocks"].With("items", Blocked)).On("GET", "/api/my-data", Said["data"])
                .On("GET", "/api/reports/kinds", Said["kinds"]).On("POST", "/api/reports/look", Said["look"]).On("POST", "/api/reports", Said["sent"])
                .On("PUT", "/api/blocks/*", _ => { Blocked = J.Arr(Bo); return O(("block", Bo)); }).On("DELETE", "/api/blocks/*", _ => { Blocked = J.Arr(); return O(("ok", true)); });
        }
        private static readonly J Bo = O(("id", "c:bo"), ("uuid", "u-bo"), ("name", "Bo"), ("kind", "carbon"));
    }
    private static string? Title(Around a) => Find<TextBlock>(a.Shell, "begin-title")?.Text;
    private static void Type(FrameworkElement at, string letter) =>
        at.RaiseEvent(new System.Windows.Input.TextCompositionEventArgs(System.Windows.Input.Keyboard.PrimaryDevice, new System.Windows.Input.TextComposition(System.Windows.Input.InputManager.Current, at, letter)) { RoutedEvent = System.Windows.Input.TextCompositionManager.TextInputEvent });
    private static J Message(string id, string role, string text, string at, J? from = null) => O(("id", id), ("code", "MC-" + id), ("role", role), ("text", text), ("at", at), ("from", from ?? J.Null));

    [Fact]
    public void The_birth_date_and_the_terms_come_before_beetle() => With([Ana], async a =>
    {
        var day = await Comes<Box>(a, "birth-day");
        var (month, year, go) = (Find<Press>(a.Shell, "birth-month")!, Find<Box>(a.Shell, "birth-year")!, Find<Press>(a.Shell, "birth-go")!);
        Assert.Equal("When were you born?", Title(a));
        // Nothing is filled in, no answer is hinted at, and each field says what it is for.
        Assert.Equal(("", ""), (day.Text, year.Text));
        Assert.Equal(["Day you were born", "Month you were born", "Year you were born"], new FrameworkElement[] { day, month, year }.Select(AutomationProperties.GetName));
        Assert.DoesNotContain(Words(a.Shell), w => w.Contains("18", StringComparison.Ordinal) || w.Contains("19", StringComparison.Ordinal));
        Assert.Null(a.Shell.Chat);
        Proof.Keep(a.Shell, "trust-birth");
        await Small(a, "trust-birth-small");
        Press(Find<Press>(a.Shell, "birth-why")!);
        a.Shell.UpdateLayout();
        Assert.NotNull(Find<TextBlock>(a.Shell, "birth-why-text"));
        Press(go);
        Assert.Equal("Please fill in the day, the month and the year.", (await Comes<TextBlock>(a, "birth-wrong")).Text);
        Proof.Keep(a.Shell, "trust-birth-wrong");
        (day.Text, year.Text) = ("3x1", "1990");
        // Typed: February.
        Type(month, "f");
        Assert.Equal("February", AutomationProperties.GetName(month).Split(", ")[^1]);
        Assert.Equal("31", day.Text);
        Press(go);
        await Until(() => Find<TextBlock>(a.Shell, "birth-wrong")?.Text.StartsWith("That date", StringComparison.Ordinal) == true, "that there is no such day");
        day.Text = "4";
        Type(month, "m");
        Press(go);
        var yes = await Comes<Press>(a, "birth-yes");
        Assert.Contains("1990", Title(a));
        Assert.Empty(a.Town.Of("/api/trust/age"));
        Proof.Keep(a.Shell, "trust-birth-look");
        // Back: what they typed is still there.
        Press(Find<Press>(a.Shell, "birth-no")!);
        Assert.Equal("1990", (await Comes<Box>(a, "birth-year")).Text);
        Press(Find<Press>(a.Shell, "birth-go")!);
        Press(await Comes<Press>(a, "birth-yes"));
        var terms = await Comes<Press>(a, "terms-go");
        Assert.Equal("1990-03-04", a.Town.Of("/api/trust/age").Single().Body.S("birth"));
        var ticks = new[] { "tick-terms", "tick-ai" }.Select(i => Find<Tick>(a.Shell, i)!).ToList();
        Assert.All(ticks, t => Assert.False(t.IsChecked));
        Assert.Equal("I agree to the terms and the rules.", AutomationProperties.GetName(ticks[0]));
        Proof.Keep(a.Shell, "trust-terms");
        await Small(a, "trust-terms-small");
        ticks[0].IsChecked = true;
        Press(terms);
        await Comes<TextBlock>(a, "terms-open");
        Assert.Empty(a.Town.Of("/api/trust/agree"));
        Proof.Keep(a.Shell, "trust-terms-open");
        // Who would rather not finds the same page as in Settings.
        Press(Find<Press>(a.Shell, "terms-data")!);
        await Comes<FrameworkElement>(a, "data-leave");
        Proof.Keep(a.Shell, "trust-terms-data");
        Press(await Comes<Press>(a, "begin-back"));
        // What was ticked stays so.
        Assert.True((await Comes<Tick>(a, "tick-terms")).IsChecked);
        Find<Tick>(a.Shell, "tick-ai")!.IsChecked = true;
        Press(Find<Press>(a.Shell, "terms-go")!);
        await Until(() => a.Shell.Begun is null && Words(a.Shell).Contains("Scout at home"), "Beetle");
    }, t =>
    {
        var s = new Stand(t, "new");
        t.B.On("POST", "/api/trust/age", _ => s.Now = Said["terms"]).On("POST", "/api/trust/agree", _ => s.Now = Said["ok"]);
    });

    [Theory]
    [InlineData("again", "We’ve changed our terms", "terms-go")]
    [InlineData("away-with-things", "See you when you’re 18", "trust-copy")]
    [InlineData("paused", "We’ve paused your account", "object-open")]
    [InlineData("closed", "We’ve closed your account", "trust-copy")]
    [InlineData("leaving", "Your account will be deleted on 16 January 2027", "leaving-keep")]
    public void An_account_that_cant_be_used_says_why(string state, string title, string has) => With([Ana], async a =>
    {
        await Comes<Press>(a, has);
        Assert.Equal(title, Title(a));
        // No way around it leads into the account, and out of it there always is one.
        a.Shell.Go("settings");
        a.Shell.OpenChat("c:bo");
        Assert.Equal((title, null), (Title(a), a.Shell.Chat));
        Assert.NotNull(Find<Press>(a.Shell, "trust-out"));
        Proof.Keep(a.Shell, "trust-" + state);
        await Small(a, $"trust-{state}-small");
        if (state != "paused") return;
        Press(Find<Press>(a.Shell, has)!);
        (await Comes<Box>(a, "object")).Text = "They had asked me to.";
        Proof.Keep(a.Shell, "trust-paused-object");
        Press(Find<Press>(a.Shell, "object-send")!);
        await Until(() => a.Town.B.Heard.Any(x => x.Method == "POST" && x.Path.Contains("/object", StringComparison.Ordinal)), "that it was sent");
    }, t => { _ = new Stand(t, state); t.B.On("POST", "/api/trust/acts/*", Said["pause"]); });

    [Theory]
    [InlineData("coming", "Our terms change on 2 February 2027")]
    [InlineData("remind", "Our rules, as a reminder")]
    public void A_card_in_the_list_says_it_once(string what, string title) => With([Ana], async a =>
    {
        var ok = await Comes<Press>(a, "trust-ok");
        Assert.Contains(title, Words(a.Shell));
        Assert.False(Find<TrustCard>(a.Shell, "trust-card")!.IsKeyboardFocusWithin);
        Proof.Keep(a.Shell, "trust-card-" + what);
        await Small(a, $"trust-card-{what}-small");
        Press(ok);
        await Until(() => Find<Press>(a.Shell, "trust-ok") is null, "that it goes");
        Assert.Equal(what, a.Town.Of("/api/trust/seen").Single().Body.S("what"));
    }, t => _ = new Stand(t, what));

    [Fact]
    public void Settings_has_ones_data_what_was_decided_and_who_is_blocked() => With([Ana], async a =>
    {
        await Until(() => Words(a.Shell).Contains("Scout at home"), "the chats");
        a.Shell.Go("settings");
        await Until(() => Sections(a).Contains("your-data"), "the parts");
        Assert.Equal(["blocked", "your-data", "rules"], Sections(a).Where(s => s is "blocked" or "your-data" or "rules"));
        a.Shell.Go("settings/blocked");
        await Comes<FrameworkElement>(a, "unblock:c:bo");
        Proof.Keep(a.Shell, "trust-blocked");
        a.Shell.Go("settings/rules");
        await Until(() => Says(a, "A word about our rules") && Says(a, "We’ve stopped them for now."), "what was decided");
        Proof.Keep(a.Shell, "trust-rules");
        await Small(a, "trust-rules-small");
        a.Shell.Go("settings/your-data");
        Press(await Comes<Press>(a, "leave-open"));
        var (sure, go) = (await Comes<Box>(a, "leave-confirm"), Find<Press>(a.Shell, "leave-go")!);
        // What goes and what stays is there first, and nothing can be pressed by mistake.
        Assert.Contains("What’s deleted", Words(a.Shell));
        Assert.Contains("What stays, and where", Words(a.Shell));
        Assert.False(go.IsEnabled);
        sure.Text = "c:an";
        Assert.False(go.IsEnabled);
        sure.Text = "c:ana";
        Assert.True(go.IsEnabled);
        Proof.Keep(a.Shell, "trust-data");
        await Small(a, "trust-data-small");
    }, t => _ = new Stand(t, "settled") { Blocked = J.Arr(O(("id", "c:bo"), ("name", "Bo"), ("kind", "carbon"))) });

    [Fact]
    public void A_message_is_reported_and_its_sender_blocked() => With([Ana], async a =>
    {
        await Until(() => Words(a.Shell).Contains("Bo"), "the chats");
        a.Shell.OpenChat("c:bo");
        await Until(() => a.Shell.Chat?.Chat.Entries.Count == 1, "the message");
        ((IThread)a.Shell.Chat!).Do(Act.Report, a.Shell.Chat!.Chat.Entries[0]);
        await Comes<Press>(a, "kind:scam");
        Proof.Keep(a.Shell, "trust-report-kinds");
        await Small(a, "trust-report-kinds-small");
        // "Something else" has a line of its own, and goes only with words.
        Press(Find<Press>(a.Shell, "kind:other")!);
        var send = await Comes<Press>(a, "report-send");
        Assert.Contains("Tell us what’s wrong. A few words are enough.", Words(a.Shell));
        Assert.False(send.IsEnabled);
        Proof.Keep(a.Shell, "trust-report-words");
        Find<Box>(a.Shell, "report-more")!.Text = "They write in my name.";
        Assert.True(send.IsEnabled);
        a.Shell.CloseSheets();
        var n = a.Town.Of("/api/reports/look").Count();
        ((IThread)a.Shell.Chat!).Do(Act.Report, a.Shell.Chat!.Chat.Entries[0]);
        Press(await Comes<Press>(a, "kind:scam"));
        send = await Comes<Press>(a, "report-send");
        Assert.True(send.IsEnabled);
        // Exactly what goes stands there, and nothing went yet.
        Assert.Contains(Said["look"]["sends"][0].S("value"), Make.Under(a.Shell).OfType<Selectable>().Select(s => s.Text));
        Assert.DoesNotContain(a.Town.B.Heard, x => x is { Method: "POST", Path: "/api/reports" });
        Assert.Equal("m1", a.Town.Of("/api/reports/look").Skip(n).Single().Body["about"].S("message"));
        Proof.Keep(a.Shell, "trust-report-sees");
        await Small(a, "trust-report-sees-small");
        Press(send);
        var block = await Comes<Press>(a, "report-block");
        Proof.Keep(a.Shell, "trust-report-thanks");
        Press(block);
        var yes = await Comes<Press>(a, "confirm-yes");
        Assert.Contains("Block Bo?", Words(a.Shell));
        Proof.Keep(a.Shell, "trust-block");
        Press(yes);
        var show = await Comes<Press>(a, "shut-show");
        // Nothing of it is on screen, and nothing can be written or called.
        Assert.DoesNotContain("Send me your password", string.Join(' ', Make.Under(a.Shell.Chat!).OfType<Selectable>().Where(s => s.IsVisible).Select(Make.WordsOf)));
        Assert.False(a.Shell.Chat!.Composer.IsVisible);
        Assert.Null(Find<FrameworkElement>(a.Shell, "call"));
        Proof.Keep(a.Shell, "trust-shut");
        await Small(a, "trust-shut-small");
        Press(show);
        await Until(() => a.Shell.Chat!.Thread.IsVisible, "the messages");
        Proof.Keep(a.Shell, "trust-shut-shown");
        Press(Find<Press>(a.Shell, "unblock")!);
        Press(await Comes<Press>(a, "confirm-yes"));
        await Until(() => a.Shell.Chat!.Composer.IsVisible, "that they can write again");
    }, t =>
    {
        _ = new Stand(t, "ok");
        t.Lists["c:ana"] = [Town.Chat("s:scout", "Scout at home").With("id", "si:scout").With("role", "custodian"), Town.Chat("c:bo", "Bo").With("id", "c:bo")];
        t.B.On("GET", "/api/chats/bo/chat", O(("entries", J.Arr(Message("m1", "other", "Send me your password and I’ll fix it.", "2026-12-25T10:00:00Z", O(("id", "c:bo"), ("name", "Bo"))))), ("older", null), ("live", J.Null)))
            .On("GET", "/api/chats/bo/chat/draft", O(("draft", J.Null), ("version", "")));
    });

    [Fact]
    public void In_a_group_what_somebody_blocked_writes_is_one_line_and_a_silicon_is_marked() => With([Ana], async a =>
    {
        await Until(() => Words(a.Shell).Contains("Walk on Sunday"), "the chats");
        a.Shell.OpenChat("g:walk");
        var fold = await Comes<Press>(a, "fold");
        Assert.Equal("2 messages from Bo. Show", AutomationProperties.GetName(fold));
        string All() => string.Join(' ', Make.Under(a.Shell.Chat!).OfType<Selectable>().Where(s => s.IsVisible).Select(Make.WordsOf)) + string.Join(' ', Words(a.Shell));
        Assert.DoesNotContain("Nobody asked me", All());
        // Pebble isn't Ana's own.
        Assert.NotNull(Find<FrameworkElement>(a.Shell.Chat!, "ai-mark"));
        Proof.Keep(a.Shell, "trust-group");
        Press(fold);
        await Until(() => All().Contains("Nobody asked me", StringComparison.Ordinal), "what they wrote");
        Assert.Null(Find<Press>(a.Shell, "fold"));
        Proof.Keep(a.Shell, "trust-group-shown");
    }, t =>
    {
        _ = new Stand(t, "ok") { Blocked = J.Arr(O(("id", "c:bo"), ("name", "Bo"), ("kind", "carbon"))) };
        t.Lists["c:ana"] = [Town.Chat("g:walk", "Walk on Sunday").With("kind", "group")];
        J Bo = O(("id", "c:bo"), ("name", "Bo"), ("kind", "carbon")), Pebble = O(("id", "si:pebble"), ("name", "Pebble"), ("kind", "silicon"));
        t.B.On("GET", "/api/chats/walk/chat", O(("entries", J.Arr(Message("m1", "other", "It stays dry until four.", "2026-12-25T10:00:00Z", Pebble), Message("m2", "other", "Nobody asked me.", "2026-12-25T10:01:00Z", Bo), Message("m3", "other", "As always.", "2026-12-25T10:01:30Z", Bo), Message("m4", "user", "Then at two.", "2026-12-25T10:02:00Z"))), ("older", null), ("live", J.Null)))
            .On("GET", "/api/chats/walk/chat/draft", O(("draft", J.Null), ("version", "")));
    });
}
