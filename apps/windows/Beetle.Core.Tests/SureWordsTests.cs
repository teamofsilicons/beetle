using Beetle.Core.Computer;

namespace Beetle.Core.Tests;

/// <summary>What is said where something is asked for or lost. Each line has to be true of what then happens.</summary>
public class SureWordsTests
{
    private static SureWords.Left Left(int unsent = 0, bool drafts = false, bool works = false) => new(unsent, drafts, works);

    [Fact]
    public void Signing_out_warns_only_of_what_would_be_lost()
    {
        Assert.Equal(new Sure("Sign out of Beetle?", "Everything is there when you come back.", "Sign out", "Stay", false), SureWords.SignOut(Left()));
        Assert.Equal(new Sure("Sign out of Beetle?", "2 messages haven’t gone out yet, and would be lost. Everything else is there when you come back.", "Sign out", "Stay"), SureWords.SignOut(Left(2)));
        Assert.StartsWith("1 message hasn’t gone out yet, and would be lost.", SureWords.SignOut(Left(1)).Text);
        Assert.Equal("Silicons stop working on this PC, and choosing what they may do here starts over. Drafts that aren’t in your account yet are deleted. Everything else is there when you come back.", SureWords.SignOut(Left(0, true, true)).Text);
        Assert.Equal(("Sign out of Acme?", "Everything is there when you come back. Your other accounts stay."), (SureWords.SignOut(Left(), "Acme", true).Title, SureWords.SignOut(Left(), "Acme", true).Text));
        Assert.Equal("Sign out of your individual account?", SureWords.SignOut(Left(), null, true).Title);
        // All of them at once: what waits in any of them.
        var all = Left(1) + Left(2, true);
        Assert.Equal((3, true, false), (all.Unsent, all.Drafts, all.Works));
        Assert.True(SureWords.SignOutAll(all).Loses);
        Assert.False(SureWords.SignOutAll(Left()).Loses);
    }

    [Fact]
    public void What_waits_is_counted_over_every_chat() => Town.With(async t =>
    {
        var hub = (await Town.In(t.Open(), "c:ana")).Hub;
        Assert.False(SureWords.Leaves(hub, null).Any);
        hub.Drafts.Add("s:pebble", Outgoing.New("one"));
        hub.Drafts.Add("s:pebble", Outgoing.New("two"));
        hub.Drafts.Add("d:c1", Outgoing.New("three"));
        hub.Drafts.Save("d:c1", new DraftState().Edited(new Draft { Text = "Half a" }));
        Assert.Equal(Left(3, true), SureWords.Leaves(hub, null));
    });

    [Fact]
    public void Deleting_says_who_may_still_know_it()
    {
        Assert.Equal(new Sure("Delete this message?", "It’s gone for everyone in this chat. Somebody may have read it already.", "Delete it", "Keep it"), SureWords.Delete(1));
        Assert.Equal("It’s gone from the chat. Pebble has read it, and may still remember it.", SureWords.Delete(1, "Pebble").Text);
        // It is signed out, or it wrote it itself.
        Assert.Equal("It’s gone from the chat. Pebble may still remember it.", SureWords.Delete(1, "Pebble", false).Text);
        Assert.Equal(("Delete 3 messages?", "They’re gone from the chat. Pebble has read them, and may still remember them.", "Delete them"), (SureWords.Delete(3, "Pebble").Title, SureWords.Delete(3, "Pebble").Text, SureWords.Delete(3, "Pebble").Yes));
    }

    [Fact]
    public void A_silicon_goes_with_all_it_has_and_an_account_stays_theirs()
    {
        Assert.Equal(new Sure("Remove Pebble?", "It stops, and its memory, its files and your chat with it go too. You can’t get them back.", "Remove Pebble", "Keep it"), SureWords.RemoveSilicon("Pebble", false));
        Assert.Contains("every chat with it go too, for everyone who uses it.", SureWords.RemoveSilicon("Pebble", true).Text);
        Assert.Equal(new Sure("Remove Claude from your Home?", "Your silicons stop using it. The account itself stays yours, and you can connect it again any time.", "Remove it", "Keep it"), SureWords.RemoveAccount("Claude", false, null));
        Assert.Equal("It’s the only one in your Home, so your silicons can’t think until you connect another. The account itself stays yours.", SureWords.RemoveAccount("Claude", true, null).Text);
        Assert.Equal(("Remove Claude from Acme’s Home?", "It’s the only one in Acme’s Home, so its silicons can’t think until you connect another. The account itself stays as it is."), (SureWords.RemoveAccount("Claude", true, "Acme").Title, SureWords.RemoveAccount("Claude", true, "Acme").Text));
    }

    [Fact]
    public void Whose_bill_and_whose_limits()
    {
        Assert.Equal("You sign in on Claude’s own page. Beetle never sees your password. Your silicons then think with this account, and use up its limits. You can take it out any time.", SureWords.BeforeSignIn("Claude", null));
        Assert.Equal("Kept in Acme’s Home, used only by its silicons. OpenAI may bill Acme for what they use.", SureWords.WithKey("OpenAI", "Acme"));
        Assert.Equal("Claude is connected. Your silicons can use it now.", SureWords.Connected("Claude", null));
    }

    [Fact]
    public void What_can_do_the_most_has_ask_each_time_first()
    {
        foreach (var part in new[] { Parts.Terminal, Parts.Files, Parts.Control, Parts.Automation }) Assert.Equal(Choices.Ask, SureWords.Order(["notify", part])[0]);
        Assert.Equal([Choices.Deny, Choices.Ask, Choices.Always], SureWords.Order([Parts.Clipboard, Parts.Apps]));
    }

    [Theory]
    [InlineData(Choices.Always, "Pebble can use your files now.")]
    [InlineData(Choices.Ask, "Pebble asks you each time.")]
    [InlineData(Choices.Deny, "OK. Pebble can’t use your files. You can change that under This PC.")]
    [InlineData("later", "It waits for you under This PC.")]
    public void An_answer_is_answered(string answer, string words) => Assert.Equal(words, SureWords.Answered("Pebble", [Parts.Files], answer));

    [Fact]
    public void Each_part_has_a_sentence_and_a_warning_that_stays_hard()
    {
        foreach (var part in Parts.Here) Assert.StartsWith("It can ", Parts.About(part));
        Assert.Equal("Pebble can run commands and see your screen now.", SureWords.Answered("Pebble", [Parts.Terminal, Parts.Screen], Choices.Always));
        Assert.Equal("Done. Pebble can’t run commands any more. What it has seen already, it may still know.", SureWords.TakenBack("Pebble", Parts.Terminal));
        Assert.Contains("send them anywhere", SureWords.Always("Pebble", Parts.Terminal).Text);
        Assert.Contains("except keys and saved passwords", SureWords.Always("Pebble", Parts.Files).Text);
        Assert.Contains("through those it can do more", SureWords.Always("Pebble", Parts.Control).Text);
        Assert.Contains("If Terminal is on Always allow too", SureWords.Always("Pebble", Parts.Automation).Text);
    }

    private static Blocked Stuck(string reason, bool fix, string? custodian = null, string? resets = null, params string[] providers) => new(reason, [.. providers], resets, fix, custodian);

    [Fact]
    public void A_silicon_that_cannot_think_says_why_and_who_can_help()
    {
        Assert.Equal("Pebble can’t answer right now: Claude wants you to sign in again. Once you have, write to Pebble again.", Stuck("signed_out", true, null, null, "Claude").Words("Pebble"));
        Assert.Equal("Pebble can’t answer right now: its Claude account needs a new sign-in. Ana can do that.", Stuck("signed_out", false, "Ana", null, "Claude").Words("Pebble"));
        Assert.Equal("Pebble can’t answer right now: its AI account needs a new sign-in.", Stuck("signed_out", false).Words("Pebble"));
        var now = DateTimeOffset.Now;
        Assert.StartsWith("Pebble can’t answer right now: your Claude account has reached its limit. It’s back at ", Stuck("limit", true, null, now.ToString("o"), "Claude").Words("Pebble", false, now));
        Assert.StartsWith("Pebble can’t answer right now: its Claude and Codex accounts have reached their limits. They’re back on ", Stuck("limit", true, null, now.AddDays(2).ToString("o"), "Claude", "Codex").Words("Pebble", true, now));
        Assert.Equal(("Use another account", "Sign in", (string?)null), (Stuck("limit", true).Button, Stuck("signed_out", true).Button, Stuck("limit", false).Button));
    }

    [Fact]
    public void Our_fault_is_said_to_be_ours_and_only_then()
    {
        Assert.Contains("on our side", SureWords.Status(503));
        Assert.Equal("That didn’t work, and it’s on our side. Please try again. (500)", SureWords.Status(500));
        Assert.DoesNotContain("our side", SureWords.Status(404));
        Assert.Equal("We can’t reach Beetle. Is your internet on?", ApiError.Unreachable().Saying);
    }
}
