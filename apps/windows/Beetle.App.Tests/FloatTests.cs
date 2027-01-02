using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Media;
using System.Windows.Threading;
using Beetle.App.Talk;
using Beetle.App.Ui;
using Beetle.App.Views;

namespace Beetle.App.Tests;

/// <summary>
/// Nothing that floats is cut off. Each kind is opened for real, from a very small window in each corner of the screen and
/// from each corner of that window, and its whole box has to be on the screen. Then the same on a screen that is smaller
/// than what is opened: it is made smaller, and what is in it scrolls. Where it goes is counted in Beetle.Core (PlacingTests).
/// </summary>
[Faults]
public class FloatTests
{
    /// <summary>A window with a button in each corner.</summary>
    private sealed class Small : IDisposable
    {
        public Window Window { get; }
        public List<Press> Corners { get; } = [];
        public Small()
        {
            var g = new Grid { Margin = new(4) };
            foreach (var v in new[] { VerticalAlignment.Top, VerticalAlignment.Bottom })
                foreach (var h in new[] { HorizontalAlignment.Left, HorizontalAlignment.Right })
                {
                    var b = Make.IconBtn("plus", $"{v} {h}", null, 28).At(h, v);
                    Corners.Add(b);
                    g.Children.Add(b);
                }
            Window = new Window { Width = 200, Height = 150, WindowStyle = WindowStyle.None, ResizeMode = ResizeMode.NoResize, Title = "beetle-test", Topmost = true, Background = Skin.Canvas, FontFamily = Skin.Font, FontSize = 15, Content = g };
            Window.Show();
            Window.Activate();
        }
        /// <summary>In a corner of the screen, 0 to 3; 4, half off it at the right.</summary>
        public void To(int corner)
        {
            var a = SystemParameters.WorkArea;
            (Window.Left, Window.Top) = corner == 4 ? (a.Right - 100, a.Top + 200) : (corner % 2 == 0 ? a.Left : a.Right - Window.Width, corner < 2 ? a.Top : a.Bottom - Window.Height);
            Window.UpdateLayout();
        }
        public void Dispose() => Window.Close();
    }

    private static void On(Func<Task> what) => Assert.True(Pc.One.On.InvokeAsync(what).Task.Unwrap().Wait(TimeSpan.FromSeconds(120)), "It did not end.");
    private static async Task Drawn() { await Dispatcher.Yield(DispatcherPriority.ContextIdle); await Dispatcher.Yield(DispatcherPriority.ContextIdle); }

    private static Box4 BoxOf(FrameworkElement e) { var (a, b) = (e.PointToScreen(new(0, 0)), e.PointToScreen(new(e.ActualWidth, e.ActualHeight))); return new(a.X, a.Y, b.X, b.Y); }
    /// <summary>The first screen without the taskbar, in its dots.</summary>
    private static Box4 Screen()
    {
        var corner = new Win.RECT { R = 1, B = 1 };
        var m = Win.MonitorFromRect(ref corner, 1);
        var i = new Win.MONITORINFO { Size = System.Runtime.InteropServices.Marshal.SizeOf<Win.MONITORINFO>() };
        Assert.True(Win.GetMonitorInfoW(m, ref i));
        return new(i.Work.L, i.Work.T, i.Work.R, i.Work.B);
    }

    /// <summary>Something that floats, open: the box that is seen, and how it is closed.</summary>
    private sealed record Up(FrameworkElement Seen, Action Close);

    private static object?[] Lines(int n) => [.. Enumerable.Range(1, n).Select(i => (object?)Make.Item($"Line {i}", "check", () => { }))];
    private static FrameworkElement Ground(DependencyObject of) => Make.Under(of).OfType<Border>().First(b => b.Background is not null && b.ActualWidth > 0);

    private static async Task<Up> Menu(ContextMenu m, UIElement by, bool above = false)
    {
        m.StaysOpen = true;
        m.Open(by, above);
        await Drawn();
        Assert.True(m.IsOpen, "The menu did not open.");
        return new(Ground(m), () => m.IsOpen = false);
    }

    private static async Task<Up> Submenu(UIElement by, int lines)
    {
        var more = Make.More("More", "dots-three", Lines(lines));
        var m = Make.Menu([.. Lines(3), more]);
        m.StaysOpen = true;
        m.Open(by);
        await Drawn();
        more.IsSubmenuOpen = true;
        await Drawn();
        Assert.True(more.IsSubmenuOpen, "The submenu did not open.");
        return new((FrameworkElement)((Popup)more.Template.FindName("PART_Popup", more)).Child, () => m.IsOpen = false);
    }

    private static async Task<Up> Tip(ToolTip t, UIElement by)
    {
        t.PlacementTarget = by;
        t.StaysOpen = true;
        t.IsOpen = true;
        await Drawn();
        return new(t, () => t.IsOpen = false);
    }

    // (Nobody presses beside it, and another window may come to the front on the machine that tests: it stays.)
    private static async Task<Up> Pop(Popup p) { p.StaysOpen = true; await Drawn(); Assert.True(p.IsOpen, "It did not open."); return new((FrameworkElement)p.Child, () => p.IsOpen = false); }

    private static Popup Calendar(UIElement by)
    {
        var p = new Popup { Child = Make.Round(Make.Scroll(new System.Windows.Controls.Calendar()), Skin.White, 12, new(4), Skin.Line) };
        Float.Open(p, by, new());
        return p;
    }
    private static Popup Picker(UIElement by, bool right)
    {
        Kinds K(string id) => new(id, id, _ => Make.Scroll(Make.Col(4, [.. Enumerable.Range(0, 60).Select(i => Make.Text($"{id} {i}"))])));
        return Pickers.Open(by, [K("emoji"), K("gif")], null, right)!;
    }

    /// <summary>Everything that opens in a window of its own, by its name.</summary>
    private static readonly (string Name, Func<UIElement, Task<Up>> Open)[] All =
    [
        ("a menu", by => Menu(Make.Menu(Lines(4)), by)),
        ("a menu above", by => Menu(Make.Menu(Lines(4)), by, true)),
        ("a long menu", by => Menu(Make.Menu(Lines(60)), by)),
        ("a menu with long words", by => Menu(Make.Menu(Make.Item(string.Join(' ', Enumerable.Repeat("a window with a long name", 20)), "monitor", () => { })), by)),
        ("a message's menu", by => Menu(new BeetleMenu().Face(Ui.Emoji.Show("👍", 23), "React with 👍", () => { }).Face(Ui.Emoji.Show("😄", 23), "React with 😄", () => { }).Group(Lines(9).Cast<MenuItem>()), by)),
        ("a submenu", by => Submenu(by, 4)),
        ("a long submenu", by => Submenu(by, 60)),
        ("the emoji picker", async by => await Pop(Picker(by, false))),
        ("the picker of the message box", async by => await Pop(Picker(by, true))),
        ("the calendar", async by => await Pop(Calendar(by))),
        ("a tip", by => Tip(new ToolTip { Content = "Settings" }, by)),
        ("a tip with long words", by => Tip(new ToolTip { Content = string.Join(' ', Enumerable.Repeat("https://example.com/a-long-address", 40)) }, by)),
        ("a card", by => Tip(new ToolTip { Content = Make.Col(6, [.. Enumerable.Range(0, 5).Select(i => Make.Text($"Limit {i}"))]) }.Stands(new(Placing.Side.Above, Placing.Line.End, 10)), by)),
    ];

    private static void Holds(Box4 room, Up up, string told)
    {
        var box = BoxOf(up.Seen);
        Assert.True(box.Wide > 8 && box.Tall > 8, $"{told}: there is nothing of it, {box}");
        Assert.True(room.Holds(box, 1), $"{told}: {box} is not all in {room}");
    }

    [Fact]
    public void Each_of_them_is_all_on_the_screen_from_every_corner() => On(async () =>
    {
        using var s = new Small();
        var room = Screen();
        foreach (var (name, open) in All)
            for (var c = 0; c < 5; c++)
            {
                s.To(c);
                // At the corner of the window that is in the corner of the screen there is the least room; the others are like one of these.
                foreach (var by in c == 4 ? new[] { s.Corners[0], s.Corners[1] } : [s.Corners[c]])
                {
                    var up = await open(by);
                    try { Holds(room, up, $"{name}, the window in corner {c}"); } finally { up.Close(); await Drawn(); }
                }
            }
    });

    [Fact]
    public void On_a_screen_smaller_than_they_are_they_get_smaller_and_scroll() => On(async () =>
    {
        using var s = new Small();
        s.To(0);
        var dots = VisualTreeHelper.GetDpi(s.Window).DpiScaleX;
        var at = BoxOf((FrameworkElement)s.Window.Content);
        var small = new Box4(at.Left, at.Top, at.Left + 300 * dots, at.Top + 240 * dots);
        Float.Screen = _ => small;
        try
        {
            foreach (var (name, open) in All)
                foreach (var by in s.Corners)
                {
                    var up = await open(by);
                    try
                    {
                        Holds(small, up, $"{name}, on a screen of 300 by 240");
                        if (name is not ("a long menu" or "a long submenu" or "a tip with long words")) continue;
                        var along = Make.Under(up.Seen).OfType<ScrollViewer>().First();
                        Assert.True(along.ScrollableHeight > 0, $"{name}: what does not fit can not be scrolled to");
                    }
                    finally { up.Close(); await Drawn(); }
                }
        }
        finally { Float.Screen = null; }
    });

    [Fact]
    public void It_goes_with_the_window_while_it_is_open() => On(async () =>
    {
        using var s = new Small();
        s.To(0);
        var up = await Menu(Make.Menu(Lines(6)), s.Corners[3]);
        try
        {
            var first = BoxOf(up.Seen);
            s.To(3);
            await Drawn();
            var then = BoxOf(up.Seen);
            Assert.True(then.Left > first.Left && then.Top > first.Top, $"It stayed at {first}: {then}");
            Holds(Screen(), up, "moved to the other corner");
            s.To(0);
            (s.Window.Width, s.Window.Height) = (420, 320);
            await Drawn();
            Holds(Screen(), up, "the window got larger");
            Assert.True(BoxOf(up.Seen).Left > BoxOf((FrameworkElement)s.Window.Content).Left + 150, "It did not follow the button.");
        }
        finally { up.Close(); }
    });

    /// <summary>What lies in the window itself: a sheet, a line that comes up, and what is offered above the message box.</summary>
    [Fact]
    public void Sheets_and_notes_are_all_in_the_smallest_window() => On(async () =>
    {
        // A chat in a window of its own is the smallest there is (Shell.cs).
        foreach (var (w, h) in new[] { (400.0, 380.0), (640.0, 480.0) })
        {
            var root = new Grid();
            var window = new Window { Width = w, Height = h, Title = "beetle-test", Background = Skin.Canvas, FontFamily = Skin.Font, FontSize = 15, Content = root };
            window.Show();
            try
            {
                foreach (var wide in new[] { 380.0, 440, 640 })
                {
                    var card = Shell.Card_(Make.Title("A sheet with a name that is rather long for it"), Make.Col(8, [.. Enumerable.Range(0, 40).Select(i => Make.Text($"Line {i}"))]), wide, () => { });
                    root.Children.Add(card);
                    await Drawn();
                    Holds(BoxOf(root), new(card, () => { }), $"a sheet of {wide} in {w} by {h}");
                    Assert.True(Make.Under(card).OfType<ScrollViewer>().First().ScrollableHeight > 0, "All of a long sheet can be scrolled to.");
                    root.Children.Clear();
                }
                // They come up beside the chat list, in Beetle's own window.
                if (w < 640) continue;
                var notes = new StackPanel { VerticalAlignment = VerticalAlignment.Top, HorizontalAlignment = HorizontalAlignment.Center, Margin = new(268, 68, 12, 0) };
                root.Children.Add(notes);
                var words = string.Join(' ', Enumerable.Repeat("That did not work, and here is why.", 30));
                for (var i = 0; i < 3; i++) notes.Children.Add(Shell.Note(words, "Try again", () => { }));
                await Drawn();
                foreach (Border n in notes.Children)
                {
                    Holds(BoxOf(root), new(n, () => { }), $"a note in {w} by {h}");
                    Holds(BoxOf(n), new(Make.Under(n).OfType<Press>().Single(), () => { }), "its button");
                }
            }
            finally { window.Close(); }
        }
    });

    [Fact]
    public void What_is_offered_above_the_message_box_is_never_taller_than_the_room_there() => On(async () =>
    {
        var list = Make.Round(Make.Scroll(Make.Col(0, [.. Enumerable.Range(0, 20).Select(i => Make.Text($"Line {i}"))])), Skin.White, 14, new(5), Skin.Line).With(b => b.MaxHeight = 320);
        var box = new Border { Height = 60, Background = Skin.Muted };
        var window = new Window { Width = 400, Height = 600, Title = "beetle-test", FontFamily = Skin.Font, FontSize = 15, Content = Make.Col(0, new Border().Grow(), new Above(Make.Col(0, list)), box) };
        window.Show();
        try
        {
            await Drawn();
            Assert.True(list.ActualHeight > 300, $"There is room for it, and it is {list.ActualHeight} tall.");
            // The window gets smaller, then the box grows under it.
            foreach (var (tall, field) in new[] { (380.0, 60.0), (380.0, 160.0), (300.0, 120.0) })
            {
                (window.Height, box.Height) = (tall, field);
                await Drawn();
                Holds(BoxOf((FrameworkElement)window.Content), new(list, () => { }), $"the list over a box of {field} in a window of {tall}");
                Assert.True(BoxOf(list).Bottom <= BoxOf(box).Top + 1, "It lies over the box.");
            }
        }
        finally { window.Close(); }
    });
}
