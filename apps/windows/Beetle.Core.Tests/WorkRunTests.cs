using Beetle.Core;

namespace Beetle.Core.Tests;

/// <summary>Turns that only worked are one line: the same rule, with the same cases, as the web's (test/timeline.test.js). And the column beside the messages.</summary>
public class WorkRunTests
{
    private static Entry E(string id, string more) => new(J.Parse($$"""{"id":"{{id}}","role":"silicon"{{more}}}""")!);
    private static Entry Worked(string id, string more = "", int? ms = 20000, int steps = 1) =>
        E(id, $",\"steps\":[{string.Join(",", Enumerable.Range(0, steps).Select(n => $"{{\"id\":\"s{n}\",\"kind\":\"tool\",\"label\":\"Ran tests\"}}"))}]{(ms is { } x ? $",\"ms\":{x}" : "")}{more}");

    private static List<string> Runs(params Entry[] list)
    {
        var o = new List<WorkRun>();
        foreach (var e in list) if (o.Count > 0 && o[^1].Takes(e)) o[^1] = o[^1].And(e); else o.Add(WorkRun.Of(e));
        return [.. o.Select(r => string.Join("+", r.Turns.Select(e => e.Id)))];
    }

    private static string Words(params int?[] ms) => new WorkRun([.. ms.Select((x, i) => Worked("t" + i, ms: x))]).Words;

    [Fact]
    public void Turns_that_only_worked_are_one_line()
    {
        Assert.Equal(["a+b+c"], Runs(Worked("a"), Worked("b"), Worked("c")));
        Assert.Equal(["a"], Runs(Worked("a")));
    }

    [Fact]
    public void What_is_said_between_keeps_them_apart()
    {
        Assert.Equal(["a+b", "u", "c+d"], Runs(Worked("a"), Worked("b"), new Entry { Id = "u", Role = "user", Text = "Hi" }, Worked("c"), Worked("d")));
        Assert.Equal(["a", "s", "b"], Runs(Worked("a"), Worked("s", ",\"text\":\"Done.\""), Worked("b")));
        Assert.Equal(["a", "f", "b"], Runs(Worked("a"), Worked("f", ",\"attachments\":[{\"kind\":\"file\",\"name\":\"plan.pdf\",\"url\":\"/f/x\"}]"), Worked("b")));
        Assert.Equal(["a", "k", "b"], Runs(Worked("a"), new Entry { Id = "k", Role = "call" }, Worked("b")));
        Assert.Equal(["a", "n", "b"], Runs(Worked("a"), new Entry { Id = "n", Role = "divider" }, Worked("b")));
    }

    [Fact]
    public void A_turn_that_failed_or_was_stopped_is_seen_on_its_own()
    {
        Assert.Equal(["a", "x", "b+c"], Runs(Worked("a"), Worked("x", ",\"error\":\"No room left\""), Worked("b"), Worked("c")));
        Assert.Equal(["a", "x", "b"], Runs(Worked("a"), Worked("x", ",\"stopReason\":\"cancelled\""), Worked("b")));
        Assert.Equal(["a+b"], Runs(Worked("a", ",\"stopReason\":\"end_turn\""), Worked("b")));
        Assert.True(new Entry(Worked("x", ",\"stopReason\":\"cancelled\"").Json).Stopped, "kept on this PC too");
    }

    [Fact]
    public void In_a_group_only_turns_of_the_same_silicon_go_together()
    {
        const string nova = ",\"from\":{\"id\":\"si:nova\",\"name\":\"Nova\"}", sol = ",\"from\":{\"id\":\"si:sol\",\"name\":\"Sol\"}";
        Assert.Equal(["a+b", "c", "d"], Runs(Worked("a", nova), Worked("b", nova), Worked("c", sol), Worked("d", nova)));
    }

    [Fact]
    public void The_line_says_the_time_and_the_steps_of_all_of_them()
    {
        Assert.Equal("Worked 16s · 2 steps", WorkRun.Of(Worked("a", ms: 16000, steps: 2)).Words);
        Assert.Equal("Worked 1s · 1 step", Words(400));
        Assert.Equal("Worked 6 min · 2 steps", Words(200000, 160000));
        Assert.Equal("Worked 59s · 1 step", Words(59400));
        Assert.Equal("Worked 1 min · 1 step", Words(59600));
        Assert.Equal("Worked 2 min · 1 step", Words(90000));
        Assert.Equal("Worked 1 h · 1 step", Words(3599000));
        Assert.Equal("Worked 1 h 5 min · 2 steps", Words(3600000, 300000));
        Assert.Equal("Worked · 2 steps", Words(null, null));
        Assert.Equal("Worked 30s · 2 steps", Words(null, 30000));
    }

    [Fact]
    public void A_line_is_drawn_again_only_when_a_turn_came_or_changed()
    {
        var run = WorkRun.Of(Worked("a")).And(Worked("b"));
        Assert.True(run.Same(WorkRun.Of(Worked("a")).And(Worked("b"))));
        Assert.False(run.Same(run.And(Worked("c"))));
        Assert.False(run.Same(WorkRun.Of(Worked("a")).And(Worked("b", steps: 2))));
    }

    [Fact]
    public void A_column_can_be_made_wider_and_put_away_unless_all_of_it_says_no()
    {
        static (bool, bool) Column(params string[] panels)
        {
            var s = Standard.Read(J.Parse($$"""{"panels":[{{string.Join(",", panels.Select((p, i) => $"{{\"id\":\"p{i}\",\"title\":\"P\",\"layout\":{{\"type\":\"text\",\"text\":\"x\"}},{p}}}"))}}]}""")!);
            return (s.SideResizes, s.SideCloses);
        }
        Assert.Equal((true, true), Column("\"place\":\"sidebar\""));
        Assert.Equal((false, true), Column("\"place\":\"sidebar\",\"resize\":false"));
        Assert.Equal((true, false), Column("\"place\":\"sidebar\",\"toggle\":false"));
        Assert.Equal((true, true), Column("\"place\":\"sidebar\",\"resize\":false,\"toggle\":false", "\"place\":\"sidebar\""));
        Assert.Equal((false, false), Column("\"place\":\"sidebar\",\"resize\":false,\"toggle\":false", "\"place\":\"sheet\""));
    }

    [Fact]
    public void A_column_is_as_it_was_left_for_each_chat()
    {
        using var t = new Temp();
        var prefs = new Prefs(new Places(t["beetle"]));
        var side = new ChatSide(prefs, "g:trip");
        Assert.Equal((true, null, 300), (side.Open, side.Width, side.Wide(300, 900)));
        side.Take();
        Assert.True(side.Drag(420.4, 900, true));
        side.Keep();
        side.Toggle();
        side = new ChatSide(new Prefs(new Places(t["beetle"])), "g:trip");
        Assert.Equal((false, 420, 420), (side.Open, side.Width, side.Wide(300, 900)));
        Assert.Equal(350, side.Wide(300, 350));                            // a smaller window: the messages keep their room
        Assert.True(new ChatSide(prefs, "c:ana").Open);

        // Dragged to the edge it is put away, and comes back as wide as it was; one that may not be stays at its least.
        side.Toggle();
        side.Take();
        Assert.False(side.Drag(40, 900, true));
        Assert.Equal((false, 420), (side.Open, side.Width));
        side.Toggle();
        Assert.True(side.Drag(40, 900, false));
        Assert.Equal(ChatSide.Least, side.Width);

        // As it came, nothing is kept of it.
        side.Set(null);
        Assert.False(new Prefs(new Places(t["beetle"]))[ChatSide.Kept].Has("g:trip"));
    }
}
