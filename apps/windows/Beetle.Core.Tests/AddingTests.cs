namespace Beetle.Core.Tests;

/// <summary>Who comes to a call that is on and who leaves it, as apps/macos/Tests/CallAddingTests.swift and Android's AddingTest.kt have it.</summary>
public class AddingTests
{
    private static RingAccount Person(string id)
    {
        var silicon = id is "scout" or "wren";
        return new("u-" + id, (silicon ? "si:" : "c:") + id, silicon ? "silicon" : "carbon", char.ToUpperInvariant(id[0]) + id[1..], null);
    }
    private static Who Who(string id) => Person(id).Who;

    /// <summary>A call placed by <paramref name="by"/>: who is on it, and who was rung, in order, each with how that went.</summary>
    private static RingCall Call(string[] on, (string Who, string State)[] rung, string state = "active", string by = "me") =>
        new("ring_1", state, null, null, Person(by), [.. on.Select(x => new RingPerson(Person(x), "joined", ""))], [.. rung.Select((r, i) => new RingInvitation("inv_" + i, Person(by), Person(r.Who), r.State))]);
    private static readonly CallTitle Bo = new(Who("bo"), "Bo from work");
    private static IEnumerable<(string, bool)> Told(List<Face> people) => people.Select(f => (f.Who.Label, f.On));

    [Fact]
    public void A_call_of_two_stays_as_it_is()
    {
        foreach (var c in new[] { Call(["me"], [("bo", "ringing")], "ringing"), Call(["me", "bo"], [("bo", "accepted")]), Call(["me"], [("bo", "missed")], "voicemail") })
        {
            var (people, name) = c.Seated("u-me", [], Bo);
            Assert.Empty(people);
            Assert.Equal(Bo, name);
        }
    }

    [Fact]
    public void A_third_shows_at_once_then_as_rung_then_on_it()
    {
        List<Who> scout = [new("si:scout", "Scout")];
        var asked = Call(["me", "bo"], [("bo", "accepted")]).Seated("u-me", scout, Bo);
        var rung = Call(["me", "bo"], [("bo", "accepted"), ("scout", "ringing")]).Seated("u-me", scout, Bo);
        foreach (var (people, name) in new[] { asked, rung })
        {
            Assert.Equal([("Bo", true), ("Scout", false)], Told(people));
            Assert.Equal(("Bo and Scout", true), (name!.Title, name.Group));
        }
        Assert.False(asked.People[^1].May, "Not before Beetle answered.");
        Assert.True(rung.People[^1].May);
        Assert.All(Call(["me", "bo", "scout"], [("bo", "accepted"), ("scout", "accepted")]).Seated("u-me", [], Bo).People, f => Assert.True(f.On));
    }

    [Fact]
    public void A_call_goes_by_whoever_is_left()
    {
        // The one who was added is gone again: as it was before, with the name the chat had.
        var (people, name) = Call(["me", "bo"], [("bo", "accepted"), ("scout", "declined")]).Seated("u-me", [], Bo);
        Assert.Empty(people);
        Assert.Equal(Bo, name);
        // The first one left: it is a call with the one who was added.
        (people, name) = Call(["me", "ana"], [("bo", "accepted"), ("ana", "accepted")]).Seated("u-me", [], Bo);
        Assert.Empty(people);
        Assert.Equal(new CallTitle(Who("ana"), "Ana"), name);
        // Nobody but one who doesn't answer yet: that shows.
        (people, name) = Call(["me"], [("bo", "accepted"), ("ana", "ringing")]).Seated("u-me", [], Bo);
        Assert.Equal([("Ana", false)], Told(people));
        Assert.Equal("Ana", name!.Title);
        // Nobody at all, as it ends: its name stays.
        Assert.Null(Call(["me"], [("bo", "accepted"), ("ana", "declined")]).Seated("u-me", [], Bo).Name);
    }

    [Fact]
    public void A_groups_own_call_keeps_its_name()
    {
        var (people, name) = Call(["me", "bo", "ana", "scout"], [("bo", "accepted"), ("ana", "accepted"), ("scout", "accepted")]).Seated("u-me", [], null);
        Assert.Null(name);
        Assert.Equal(3, people.Count);
    }

    [Fact]
    public void Only_those_not_on_it_and_not_rung_can_be_added()
    {
        // One who declined, missed it or left can be rung again.
        Assert.Equal(["c:me", "c:bo", "si:scout"], Call(["me", "bo"], [("bo", "accepted"), ("scout", "ringing"), ("ana", "declined"), ("cy", "missed"), ("dee", "accepted")]).There());
        var twice = Call(["me", "bo"], [("bo", "accepted"), ("ana", "declined"), ("ana", "ringing")]);
        Assert.Contains("c:ana", twice.There());
        Assert.Equal([("Bo", true), ("Ana", false)], Told(twice.Seats("u-me", [])));
    }

    [Fact]
    public void It_can_be_added_to_while_it_stands()
    {
        var on = new CallNow("c:7", "Ana", Who("ana"), false) { RingId = "ring_1", Phase = CallPhase.On, AnsweredAt = DateTimeOffset.UnixEpoch };
        Assert.True(on.Stands());
        Assert.True((on with { Phase = CallPhase.Ringing, AnsweredAt = null }).Stands());
        Assert.True((on with { Phase = CallPhase.Joining }).Stands(), "Joining again: for Ring they are on it all along.");
        foreach (var no in new[] { on with { Phase = CallPhase.Joining, AnsweredAt = null }, on with { Phase = CallPhase.Voicemail }, on with { Phase = CallPhase.Over }, on with { Phase = CallPhase.Starting, RingId = null } }) Assert.False(no.Stands());
        var old = new Features(J.Parse("""{"dm":true}""")!);
        Assert.False(old.AddToCall || old.RemoveFromCall || old.JoinCall || old.ShareScreen);
    }

    [Fact]
    public void Those_not_rung_are_said_once()
    {
        // Ring keeps a busy silicon's invitation: it is said from the answer, and not once more as the call is read.
        var c = Call(["me"], [("bo", "accepted"), ("scout", "busy"), ("ana", "ringing")]);
        var missed = c.Missed([new("si:scout", "Scout", "busy", "Scout is on another call.")]);
        Assert.Equal("Scout is on another call.", Adding.NotRungWords(missed));
        Assert.Equal(["inv_2"], c.Rung([Who("scout"), Who("ana")], missed).Select(r => r.Invitation));
        // Asked again after a break, or added by somebody else meanwhile: rung all the same, so nothing is wrong.
        Assert.Empty(Call(["me"], [("ana", "ringing")]).Missed([new("c:ana", "Ana", "conflict", "c:ana is already being rung.")]));
    }

    [Fact]
    public void Not_rung_in_words()
    {
        Assert.Null(Adding.NotRungWords([]));
        Assert.Equal("Scout and Wren are on another call.", Adding.NotRungWords([new("si:scout", "Scout", "busy", null), new("si:wren", "Wren", "busy", null)]));
        Assert.Equal("Couldn’t ring Ana. No such account.", Adding.NotRungWords([new("c:ana", "Ana", "account_not_found", "No such account.")]));
        Assert.Equal("Scout is on another call. Couldn’t ring Ana and Cy.", Adding.NotRungWords([new("si:scout", "Scout", "busy", null), new("c:ana", "Ana", "x", "One."), new("c:cy", "Cy", "y", "Two.")]));
    }

    [Fact]
    public void Those_who_do_not_come_are_said_and_the_others_not()
    {
        var added = new Dictionary<string, Who> { ["inv_1"] = Who("ana"), ["inv_2"] = Who("cy"), ["inv_3"] = Who("dee"), ["inv_4"] = Who("scout") };
        var over = Call(["me", "bo", "dee"], [("bo", "declined"), ("ana", "declined"), ("cy", "missed"), ("dee", "accepted"), ("scout", "ringing")]).Over(added);
        // Not one still rung, nor one who was not added from here.
        Assert.Equal(["inv_1", "inv_2", "inv_3"], over.Select(s => s.Invitation));
        Assert.Equal("Ana declined. Cy didn’t pick up.", Adding.DidNotCome(over));
        Assert.Null(Adding.DidNotCome([.. over.Where(s => s.State == "accepted")]));
        Assert.Null(Adding.DidNotCome([new("inv_9", Who("ana"), "cancelled")]));
    }

    [Fact]
    public void Who_placed_it_takes_anybody_off_and_the_others_those_they_added()
    {
        static RingInvitation Inv(string id, string from, string state) => new("inv_" + id, Person(from), Person(id), state);
        var c = new RingCall("ring_1", "active", null, null, Person("ana"), [.. new[] { "ana", "me", "scout" }.Select(x => new RingPerson(Person(x), "joined", ""))], [Inv("me", "ana", "accepted"), Inv("scout", "me", "accepted"), Inv("bo", "ana", "ringing")]);
        string[] all = ["ana", "me", "scout", "bo"];
        Assert.Equal([false, false, true, false], all.Select(x => c.MayRemove(Person(x), "u-me")));
        Assert.Equal([false, true, true, true], all.Select(x => c.MayRemove(Person(x), "u-ana")));
        Assert.False(c.MayRemove(Person("scout"), ""), "Who they are is not known yet.");
    }

    [Fact]
    public void Being_taken_off_is_no_hanging_up()
    {
        static RingCall Mine(string state, bool removed) => new("ring_1", "active", null, null, null, [new RingPerson(Person("me"), state, "") { Removed = removed }], []);
        Assert.True(Mine("left", true).WasRemoved("u-me"));
        Assert.False(Mine("left", false).WasRemoved("u-me"));
        Assert.False(Mine("joined", true).WasRemoved("u-me"), "Asked back, and on it again.");
        Assert.False(Mine("left", true).WasRemoved("u-ana"));
    }

    [Fact]
    public void The_carbon_is_found_on_it_by_their_account_else_by_how_the_call_came_about()
    {
        var c = Call(["ana", "me"], [("me", "accepted"), ("bo", "ringing")], by: "ana");
        Assert.Equal("u-me", c.MeAmong("c:me", false, null)?.Uuid);
        Assert.Equal("u-bo", c.MeAmong(null, true, "inv_1")?.Uuid);
        Assert.Equal("u-ana", c.MeAmong(null, false, null)?.Uuid);
    }

    [Fact]
    public void What_is_said_of_a_groups_call_and_of_those_still_rung()
    {
        static GroupCall G(int count, params string[] names) => new("ring_1", "g:trip", count, [.. names.Select(n => n == "Scout Two" ? new Who("si:scout", n) : new Who("c:x", n))], false);
        Assert.Equal("c:g:trip", G(0, "Ana Ruiz").Key);
        Assert.Equal("Ana is on a call", G(0, "Ana Ruiz").Words());
        Assert.Equal("Ana and Scout Two are on a call", G(0, "Ana Ruiz", "Scout Two").Words());
        Assert.Equal("Ana, Bo and 1 other are on a call", G(3, "Ana", "Bo").Words());
        Assert.Equal("A call is going on", G(0).Words());

        var n = new CallNow(null, "Ana", Who("ana"), true) { Phase = CallPhase.On, People = [new(Who("ana"), true), new(Who("bo"), false)] };
        Assert.Equal("Ringing Bo…", n.StillRung());
        Assert.Null((n with { Phase = CallPhase.Ringing }).StillRung());
        Assert.Null((n with { People = [new(Who("ana"), true)] }).StillRung());
        Assert.Equal(["Remove Ana from the call", "Stop ringing Bo"], n.People.Select(Adding.Taking));
    }

    [Fact]
    public void A_screen_is_sent_in_its_own_shape_and_no_larger_than_Ring_takes()
    {
        Assert.Equal((1920, 1080), Nv12.Fit(3840, 2160, Nv12.ScreenWidth, Nv12.ScreenHeight));
        Assert.Equal((1728, 1080), Nv12.Fit(2560, 1600, Nv12.ScreenWidth, Nv12.ScreenHeight));
        Assert.Equal((1280, 720), Nv12.Fit(1280, 720, Nv12.ScreenWidth, Nv12.ScreenHeight));
        Assert.Equal((1080, 1920), Nv12.Fit(1440, 2560, Nv12.ScreenWidth, Nv12.ScreenHeight));
    }

    /// <summary>A screen's colours on their way into a call, and out of it again at the other end.</summary>
    [Fact]
    public void A_picture_keeps_its_colours_there_and_back()
    {
        const int w = 8, h = 4, stride = w * 4 + 12;
        (byte R, byte G, byte B)[] colours = [(255, 0, 0), (0, 0, 255), (255, 255, 255), (0, 0, 0), (30, 120, 60), (200, 180, 40)];
        foreach (var (r, g, b) in colours)
        {
            var from = new byte[stride * h];
            for (var i = 0; i < h; i++) for (var x = 0; x < w; x++) (from[i * stride + x * 4], from[i * stride + x * 4 + 1], from[i * stride + x * 4 + 2]) = (b, g, r);
            var feed = new VideoFeed();
            feed.PutOwn(Nv12.OfBgra(from, stride, w, h, new byte[Nv12.Bytes(w, h)]));
            Assert.True(feed.Read((to, _, _, _) => { for (var i = 0; i < w * h; i++) Assert.True(Math.Abs(to[i * 4] - b) < 5 && Math.Abs(to[i * 4 + 1] - g) < 5 && Math.Abs(to[i * 4 + 2] - r) < 5, $"{r},{g},{b} came back as {to[i * 4 + 2]},{to[i * 4 + 1]},{to[i * 4]}"); }));
        }
    }
}
