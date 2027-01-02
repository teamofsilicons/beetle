using System.Windows.Data;

namespace Beetle.App.Talk;

/// <summary>What the plus beside the box opens: each thing that can be added to a message, with its icon on its colour and a few words about it. The other apps have the same, in the same order.</summary>
public static class AddMenu
{
    public static MenuItem Line(string words, string about, string icon, string tone, Action go)
    {
        var t = Tones.All[tone];
        var i = new MenuItem { Header = words, HeaderTemplate = Two(about), Icon = Round(Icon(icon, 19, Skin.Of(t.Ink), true).With(x => { x.HorizontalAlignment = HorizontalAlignment.Center; x.VerticalAlignment = VerticalAlignment.Center; }), Skin.Of(t.Tint), 10).Wide(34).Tall(34), Foreground = Skin.Ink, MinWidth = 236 };
        i.Click += (_, _) => go();
        return i;
    }

    /// <summary>Its name, which is the line's own, and under it a few words.</summary>
    private static DataTemplate Two(string about)
    {
        FrameworkElementFactory Words(double size, Brush ink) { var f = new FrameworkElementFactory(typeof(TextBlock)); f.SetValue(TextBlock.FontSizeProperty, size); f.SetValue(TextBlock.ForegroundProperty, ink); return f; }
        var (name, more, both) = (Words(14.5, Skin.Ink), Words(12, Skin.Soft), new FrameworkElementFactory(typeof(StackPanel)));
        name.SetBinding(TextBlock.TextProperty, new Binding());
        name.SetValue(TextBlock.FontWeightProperty, FontWeights.Medium);
        more.SetValue(TextBlock.TextProperty, about);
        both.AppendChild(name);
        both.AppendChild(more);
        return new DataTemplate { VisualTree = both };
    }
}

/// <summary>Holds something right above where it stands, over what is there, and takes no room itself. It is never taller than the window has room there: then what is in it scrolls.</summary>
public sealed class Above : Canvas
{
    private const double Edge = 8, Least = 60;
    private readonly FrameworkElement _what;
    public Above(FrameworkElement what)
    {
        _what = what;
        Height = 0;
        SetBottom(what, 0);
        Children.Add(what);
        SizeChanged += (_, _) => _what.Width = ActualWidth;
        // The room gets less when the window does, and when what is under it grows: several lines are written, a file is added.
        LayoutUpdated += (_, _) => Fit();
    }

    private void Fit()
    {
        if (!IsVisible || _what.ActualHeight == 0 || Window.GetWindow(this)?.Content is not FrameworkElement all) return;
        var room = Math.Max(Least, TranslatePoint(new(), all).Y - Edge);
        if (!(Math.Abs(_what.MaxHeight - room) < 0.5)) _what.MaxHeight = room;
    }
}
