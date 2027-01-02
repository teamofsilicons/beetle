using System.Windows;
using System.Windows.Automation;
using System.Windows.Input;
using Beetle.App.Ui;
using Beetle.App.Views;
using Town = Beetle.Core.Tests.Town;

namespace Beetle.App.Tests;

/// <summary>Esc closes what is on top and in the end the chat, and Beetle opens with the list and no chat.</summary>
[Faults]
public class EscTests : InAcme
{
    private static void Key_(UIElement at, Key key)
    {
        KeyEventArgs Of(RoutedEvent e) => new(Keyboard.PrimaryDevice, PresentationSource.FromVisual(at)!, 0, key) { RoutedEvent = e };
        var first = Of(Keyboard.PreviewKeyDownEvent);
        at.RaiseEvent(first);
        if (!first.Handled) at.RaiseEvent(Of(Keyboard.KeyDownEvent));
    }
    private static void Chats(Town t)
    {
        t.Lists["c:ana"] = [Town.Chat("c:bo", "Bo", 2).With("id", "c:bo"), Town.Chat("c:cy", "Cy", 1).With("id", "c:cy")];
        J One(string id, string role, string text) => O(("id", id), ("code", "MC-" + id), ("role", role), ("text", text), ("at", "2026-12-25T10:00:00Z"));
        foreach (var who in new[] { "bo", "cy" })
            t.B.On("GET", $"/api/chats/{who}/chat", O(("entries", J.Arr(One("m1", "other", "Are you coming?"))), ("older", J.Null), ("live", J.Null))).On("GET", $"/api/chats/{who}/chat/draft", O(("draft", J.Null), ("version", "")))
                .On("GET", $"/api/chats/{who}/chat?peek=1", O(("entries", J.Arr(One("m1", "other", "Are you coming?"))), ("older", J.Null), ("live", J.Null))).On("PUT", $"/api/chats/{who}/chat/draft", a => O(("draft", a.Body["draft"]), ("version", "v1")));
    }
    private static int Unread(string key) => Here.Repo.Item(key)!.Unread;

    [Fact]
    public void Beetle_opens_with_the_list_and_marks_nothing_as_read() => With([Ana], async a =>
    {
        // One from before this kept the last chat.
        await Until(() => Words(a.Shell).Contains("Bo"), "the chats");
        Assert.Null(a.Shell.Chat);
        Assert.NotNull(Find<FrameworkElement>(a.Shell, "welcome"));
        await Task.Delay(300);
        Assert.Equal((2, 1), (Unread("c:bo"), Unread("c:cy")));
        Assert.DoesNotContain(a.Town.B.Heard, x => x.Path.StartsWith("/api/chats/", StringComparison.Ordinal));
        Proof.Keep(a.Shell, "opened-anew");
        // A press on a notification or a link still opens exactly its chat.
        a.Shell.OpenChat("c:cy");
        await Until(() => a.Shell.Chat?.Chat.Entries.Count == 1, "its message");
        Assert.Equal("c:cy", a.Shell.Chat!.Chat.Key);
    }, Chats);

    [Fact]
    public void Each_press_closes_one_thing_and_in_the_end_the_chat() => With([Ana], async a =>
    {
        await Until(() => Words(a.Shell).Contains("Bo"), "the chats");
        a.Shell.OpenChat("c:bo");
        await Until(() => a.Shell.Chat?.Chat.Entries.Count == 1, "its message");
        var (v, c) = (a.Shell.Chat!, a.Shell.Chat!.Chat);
        var box = Make.Under(v.Composer).OfType<Box>().First();
        box.Text = "On my way";
        v.Side("info");
        c.StartReply(c.Entries[0]);
        a.Shell.Go("settings/help");
        Assert.True(Here.Hub.Covered);
        await Task.Delay(50);
        Key_(a.Shell.Settings!, Key.Escape);
        Assert.Null(a.Shell.Settings);
        Assert.False(Here.Hub.Covered);
        Assert.NotNull(c.Reply);
        Key_(box, Key.Escape);
        Assert.Null(c.Reply);
        Assert.NotNull(Find<FrameworkElement>(a.Shell, "call"));
        Assert.Same(v, a.Shell.Chat);
        Assert.NotNull(Make.Under(v).OfType<Talk.SidePage>().FirstOrDefault());
        Key_(box, Key.Escape);
        Assert.Null(Make.Under(v).OfType<Talk.SidePage>().FirstOrDefault());
        Assert.Same(v, a.Shell.Chat);
        Key_(box, Key.Escape);
        Assert.Null(a.Shell.Chat);
        Assert.Equal("On my way", c.Input);
        await Until(() => Find<FrameworkElement>(a.Shell, "welcome") is not null, "the first page");
        // The keyboard is in the list, on the chat that was open, and goes on from there.
        await Until(() => Keyboard.FocusedElement is Press p && AutomationProperties.GetAutomationId(p) == "chat:c:bo", "the chat in the list");
        Proof.Keep(a.Shell, "esc-closed");
        Key_((UIElement)Keyboard.FocusedElement, Key.Down);
        Assert.Equal("chat:c:cy", AutomationProperties.GetAutomationId((DependencyObject)Keyboard.FocusedElement));
        // With no chat open it does nothing.
        Key_((UIElement)Keyboard.FocusedElement, Key.Escape);
        Assert.Null(a.Shell.Chat);
        a.Shell.OpenChat("c:bo");
        await Until(() => a.Shell.Chat is not null, "the chat again");
        Assert.Equal("On my way", Make.Under(a.Shell.Chat!.Composer).OfType<Box>().First().Text);
    }, Chats);
}
