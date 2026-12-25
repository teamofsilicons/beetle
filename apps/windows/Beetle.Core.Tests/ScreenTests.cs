using Beetle.Core.Computer;

namespace Beetle.Core.Tests;

public class ScreenTests
{
    private static TermScreen S(string text, int cols = 20, int rows = 5) { var s = new TermScreen(cols, rows); s.Write(text); return s; }

    [Fact]
    public void Lines_wrap_and_scroll_and_what_scrolled_off_is_kept()
    {
        var s = S("abcdefghij", 4, 2);
        Assert.Equal(("efgh", "ij"), (s.TextOf(0), s.TextOf(1)));
        Assert.Equal((1, "abcd"), (s.Past, s.TextOf(-1)));
        s = S("1\r\n2\r\n3\r\n4", 10, 3);
        Assert.Equal("1\n2\n3\n4\n", s.Text());
    }

    [Fact]
    public void The_cursor_goes_where_it_is_told_and_things_are_wiped()
    {
        var s = S("hello world\u001b[1;7H\u001b[K!\u001b[3;2Hx");
        Assert.Equal(("hello !", " x"), (s.TextOf(0), s.TextOf(2)));
        s.Write("\u001b[2J\u001b[H");
        Assert.Equal("", s.TextOf(0));
        s.Write("abc\u001b[1G\u001b[2@\u001b[1;5H\u001b[1P");
        Assert.Equal("  ab", s.TextOf(0));
    }

    [Fact]
    public void Colours_are_read()
    {
        var s = S("\u001b[1;31mR\u001b[38;5;200mP\u001b[48;2;1;2;3mB\u001b[0mN\u001b[92mG");
        var l = s.Line(0);
        Assert.Equal((1, true), (l[0].Look.Fore, l[0].Look.Bold));
        Assert.Equal(200, l[1].Look.Fore);
        Assert.Equal(0x1010203, l[2].Look.Back);
        Assert.Equal(Look.Usual, l[3].Look);
        Assert.Equal(10, l[4].Look.Fore);
    }

    [Fact]
    public void A_full_screen_program_leaves_the_screen_as_it_was()
    {
        var s = S("$ vim\r\n");
        s.Write("\u001b[?1049h\u001b[?1h\u001b[H~ file\u001b[?25l");
        Assert.True(s.Alternate && s.AppKeys && !s.CursorShown);
        Assert.Equal("~ file", s.TextOf(0));
        s.Write("\u001b[?25h\u001b[?1l\u001b[?1049l$ ");
        Assert.Equal(("$ vim", "$"), (s.TextOf(0), s.TextOf(1)));
        Assert.False(s.Alternate || s.AppKeys);
    }

    [Fact]
    public void Wide_letters_take_two_places_and_cut_ones_wait()
    {
        var s = S("你好!");
        Assert.Equal(5, s.X);
        s = new TermScreen(20, 3);
        s.Write("\ud83e");
        s.Write("\udd8a!\u001b");
        s.Write("[31mr");
        Assert.Equal("🦊!r", s.TextOf(0));
        Assert.Equal(1, s.Line(0)[3].Look.Fore);
    }

    [Fact]
    public void A_part_of_the_screen_scrolls_by_itself()
    {
        var s = S("a\r\nb\r\nc\r\nd\r\ne");
        s.Write("\u001b[2;4r\u001b[4;1H\n");
        Assert.Equal("a c d  e", string.Join(' ', Enumerable.Range(0, 5).Select(s.TextOf)));
        Assert.Equal(0, s.Past);
    }

    [Fact]
    public void Titles_and_folders_are_heard_and_junk_is_not()
    {
        var s = S("\u001b]0;npm run dev\u0007\u001b]9;9;\"C:\\code\"\u001b\\ok\u001bP1$r0m\u001b\\\u001b(B!");
        Assert.Equal(("npm run dev", @"C:\code", "ok!"), (s.Title, s.Cwd, s.TextOf(0)));
    }

    [Fact]
    public void A_new_size_keeps_the_words()
    {
        var s = S("one\r\ntwo\r\nthree", 10, 3);
        s.Resize(6, 2);
        Assert.Equal(("two", "three", "one"), (s.TextOf(0), s.TextOf(1), s.TextOf(-1)));
        s.Resize(12, 4);
        s.Write("!");
        Assert.Equal("three!", s.TextOf(1));
    }

    [Fact]
    public void Anything_at_all_can_be_printed()
    {
        var r = new Random(7);
        var s = new TermScreen(30, 8);
        const string some = "\u001b[]?;0123456789hlmHJKABCDrXPLM@STsu78cDEM\r\n\t\b\u0007ab你🦊\u001bP\\\u009b";
        for (var i = 0; i < 40_000; i++) { s.Write(some[r.Next(some.Length)].ToString()); if (i % 997 == 0) s.Resize(r.Next(1, 60), r.Next(1, 20)); }
        Assert.InRange(s.X, 0, s.Cols - 1);
        Assert.InRange(s.Y, 0, s.Rows - 1);
        _ = s.Text();
    }
}
