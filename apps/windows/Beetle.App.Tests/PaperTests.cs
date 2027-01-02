using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using Beetle.App.Ui;

namespace Beetle.App.Tests;

/// <summary>The list is the base, and what is open lies on it as a sheet of paper.</summary>
[Faults]
public class PaperTests : InTown
{
    private static Rect Of(FrameworkElement e, Visual at) => e.TransformToAncestor(at).TransformBounds(new(e.RenderSize));

    [Fact]
    public void What_is_open_is_a_sheet_on_the_base() => With([Ana], async a =>
    {
        var shell = a.Shell;
        await Until(() => Words(shell).Contains("Scout at home"), "the chats");
        var paper = Find<Border>(shell, "paper")!;
        var all = (FrameworkElement)shell.Content;
        var at = Of(paper, all);
        // Windows' own title bar is the base above it. Beside it and below it there are 8.
        Assert.Equal((0, 8, 8), (Math.Round(at.Top), Math.Round(all.ActualWidth - at.Right), Math.Round(all.ActualHeight - at.Bottom)));
        Assert.Equal(Skin.White.Color, ((SolidColorBrush)paper.Background).Color);
        Assert.Equal(Skin.Edge.Color, ((SolidColorBrush)paper.BorderBrush).Color);
        var row = Find<Press>(shell, "chat:s:scout")!;
        Assert.Equal(50, row.ActualHeight);
        Assert.Equal(8, Math.Round(at.Left - Of(row, all).Right));
        Proof.Keep(shell, "paper-none");

        shell.OpenChat("s:scout");
        await Until(() => Find<Box>(shell, "composer") is not null, "the chat");
        await Task.Delay(200);
        Assert.Equal(Skin.Pressed.Color, ((SolidColorBrush)Find<Press>(shell, "chat:s:scout")!.Background).Color);
        Assert.Equal(at, Of(paper, all));
        Proof.Keep(shell, "paper-chat");
        await Small(a, "paper-chat-small");

        // The search is a field that is always there.
        var find = Find<Box>(shell, "search")!;
        Assert.Contains("Ctrl K", Words(shell));
        find.Text = "Bo";
        Assert.DoesNotContain("Ctrl K", Words(shell));
        Proof.Keep(shell, "paper-search");
        find.Text = "";

        shell.Go("settings/general");
        var page = await Comes<Border>(a, "settings-paper");
        await Task.Delay(200);
        var (inner, outer) = (Of(page, all), Of((FrameworkElement)VisualTreeHelper.GetParent(page), all));
        Assert.Equal((8, 8, 8), (Math.Round(inner.Top - outer.Top), Math.Round(outer.Right - inner.Right), Math.Round(outer.Bottom - inner.Bottom)));
        Proof.Keep(shell, "paper-settings");
        await Small(a, "paper-settings-small");

        // And so does a page that fills the window.
        shell.Go("accounts/add");
        var begin = await Comes<Border>(a, "begin-paper");
        await Task.Delay(200);
        var whole = Of(begin, all);
        Assert.Equal((0, 8, 8), (Math.Round(whole.Top), Math.Round(whole.Left), Math.Round(all.ActualWidth - whole.Right)));
        Proof.Keep(shell, "paper-add");
    });

    /// <summary>In a small window words keep room to be read: what stands at their end goes under them.</summary>
    [Fact]
    public void A_row_that_gets_too_narrow_puts_its_end_under_its_words() => With([Ana], a =>
    {
        var (words, end) = (Make.Text("Who can let guests in from outside"), new Border { Width = 200, Height = 30 });
        var row = Make.Row(10, new Border { Width = 20, Height = 20 }, words.Grow(), end).Breaks(120);
        void At(double wide) { row.Measure(new(wide, double.PositiveInfinity)); row.Arrange(new(0, 0, wide, row.DesiredSize.Height)); }
        At(500);
        Assert.Equal((300, 0, 30), (Of(end, row).Left, Of(end, row).Top, row.ActualHeight));
        At(300);
        Assert.Equal(30, Of(end, row).Left);
        Assert.True(Of(end, row).Top >= Of(words, row).Bottom && Of(end, row).Bottom <= row.ActualHeight, $"{Of(words, row)} and {Of(end, row)}");
        Assert.True(words.ActualWidth <= 270 && words.ActualWidth > 120, $"{words.ActualWidth}");
        At(500);
        Assert.Equal(300, Of(end, row).Left);
        return Task.CompletedTask;
    });
}
