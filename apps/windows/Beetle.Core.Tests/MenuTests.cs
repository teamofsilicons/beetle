using Beetle.Core;
using static Beetle.Core.MenuWalk;

namespace Beetle.Core.Tests;

/// <summary>Beetle's own menu: where the keys go in it, what is in it and in which order, and long names.</summary>
public sealed class MenuTests
{
    private static MenuWalk Walk() => new(7, ["Reply", "Copy", "Forward", "Select", "Save Screenshot.png", "Info", "Delete"]);

    [Fact]
    public void The_arrows_go_through_the_faces_and_the_lines()
    {
        var w = Walk();
        int Go(Way s) { w.Go(s); return w.At; }
        Assert.Equal(0, Go(Way.Down));
        Go(Way.Right);
        Assert.Equal(2, Go(Way.Right));
        Assert.Equal(7, Go(Way.Down));
        Assert.Equal(7, Go(Way.Right));
        Assert.Equal(8, Go(Way.Down));
        Go(Way.Up);
        Assert.Equal(2, Go(Way.Up)); // the face it came from
        Assert.Equal(13, Go(Way.Up)); // round to the last line
        Assert.Equal(2, Go(Way.Down));
        Go(Way.First);
        Assert.Equal(6, Go(Way.Left));
        Assert.Equal(13, Go(Way.Last));
        var none = new MenuWalk(0, ["A", "B"]);
        none.Go(Way.Up);
        Assert.Equal(1, none.At);
        none.Go(Way.Down);
        Assert.Equal(0, none.At);
    }

    [Fact]
    public void Letters_go_to_the_line_that_begins_with_them()
    {
        var w = Walk();
        int Type(string s, double at) { w.Type(s, at); return w.At; }
        Assert.Equal(10, Type("s", 1));
        Assert.Equal(11, Type("s", 1.3)); // the next with an s
        Assert.Equal(10, Type("s", 1.6));
        Type("S", 5);
        Assert.Equal(11, Type("a", 5.2));
        Assert.Equal(13, Type("d", 9));
        Assert.Equal(13, Type("x", 12)); // none begins with it
        Assert.Equal(12, Type("i", 12.2)); // and the next one counts by itself
    }

    [Fact]
    public void A_long_name_keeps_its_beginning_and_its_end()
    {
        const string name = "Save Screenshot 2026-12-29 at 10.24.02 AM.png";
        Assert.Equal(name, Menus.Middle(name, 100, s => s.Length));
        var cut = Menus.Middle(name, 30, s => s.Length);
        Assert.StartsWith("Save Screenshot", cut);
        Assert.EndsWith(".02 AM.png", cut);
        Assert.Contains("…", cut);
        Assert.InRange(cut.Length, 28, 30);
        // An emoji is never cut in two.
        for (var n = 1; n < 20; n++) { var s = Menus.Middle("🙂🙂🙂🙂🙂🙂🙂🙂🙂🙂", n, x => x.Length); Assert.Equal(s.Count(char.IsHighSurrogate), s.Count(char.IsLowSurrogate)); }
    }

    [Fact]
    public void A_messages_acts_are_in_groups_with_deleting_last()
    {
        var all = Enum.GetValues<Act>();
        var g = Acts.Groups(all);
        Assert.Equal([Act.Reply, Act.Copy, Act.Forward, Act.Edit, Act.Pin, Act.Unpin], g[0]);
        Assert.Equal([Act.Select, Act.Save, Act.Reactions], g[1].Take(3));
        Assert.Equal([Act.Info, Act.Inspect, Act.Edits], g[2]);
        Assert.Equal([Act.Report, Act.Delete], g[3]);
        Assert.Equal(all.Length, g.Sum(x => x.Count));
    }
}
