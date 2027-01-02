using System.Globalization;

namespace Beetle.App.Ui;

/// <summary>
/// Beetle's own menu for what can be done with something: a row of faces that can be pressed, then lines with their icons in
/// groups. It opens where the pointer is (<see cref="Float.AtPointer"/>) or at a button (<see cref="Make.Open"/>).
/// <code>new BeetleMenu().Face(Emoji.Show("👍", 23), "React with 👍", React).Group([Item("Reply", "arrow-bend-up-left", Reply)]).Group([Item("Delete", "trash", Delete, true)])</code>
/// The arrows, the first letters, Home and End go through it, Return chooses, Escape, a click beside it and the wheel close it.
/// </summary>
public sealed class BeetleMenu : ContextMenu
{
    /// <summary>The widest a line's words get.</summary>
    private const double Most = 236;
    private MenuWalk? _walk;

    public BeetleMenu() => SetResourceReference(StyleProperty, typeof(ContextMenu));

    /// <summary>One more in the row at the top. <paramref name="on"/>: it is given already.</summary>
    public BeetleMenu Face(UIElement look, string says, Action go, bool on = false)
    {
        var f = new FaceItem { Header = look, IsChecked = on, ToolTip = says }.Called(says);
        f.Click += (_, _) => go();
        Items.Add(f);
        return this;
    }

    /// <summary>Lines that belong together, with a thin line over them. Nothing when there are none.</summary>
    public BeetleMenu Group(IEnumerable<MenuItem?> lines)
    {
        var all = lines.OfType<MenuItem>().ToList();
        if (all.Count > 0 && Items.Count > 0) Items.Add(new Separator());
        foreach (var i in all) { Shorten(i); Items.Add(i); }
        return this;
    }

    /// <summary>Long words keep their beginning and their end. All of them show when the pointer rests there, and are read out.</summary>
    private static void Shorten(MenuItem i)
    {
        if (i.Header is not string words) return;
        var face = new Typeface(Skin.Font, FontStyles.Normal, FontWeights.Normal, FontStretches.Normal);
        var cut = Menus.Middle(words, Most, w => new FormattedText(w, CultureInfo.CurrentUICulture, FlowDirection.LeftToRight, face, 14, Brushes.Black, 1).WidthIncludingTrailingWhitespace);
        if (cut == words) return;
        i.Header = cut;
        i.ToolTip = words;
        i.Called(words);
    }

    protected override void OnPreviewKeyDown(KeyEventArgs e)
    {
        base.OnPreviewKeyDown(e);
        if (e.Handled || Keyboard.Modifiers is not (ModifierKeys.None or ModifierKeys.Shift)) return;
        var all = Items.OfType<MenuItem>().Where(i => i is { IsEnabled: true, IsVisible: true }).ToList();
        if (all.Any(i => i.IsSubmenuOpen)) return;
        _walk ??= new MenuWalk(all.Count(i => i is FaceItem), [.. all.Where(i => i is not FaceItem).Select(i => i.Header as string ?? System.Windows.Automation.AutomationProperties.GetName(i))]);
        // (The pointer may have gone somewhere else since.)
        _walk.At = all.FindIndex(i => i.IsHighlighted);
        if (e.Key == Key.Right && _walk.At >= 0 && all[_walk.At].HasItems) return;
        switch (e.Key)
        {
            case Key.Up: _walk.Go(MenuWalk.Way.Up); break;
            case Key.Down: _walk.Go(MenuWalk.Way.Down); break;
            case Key.Left: _walk.Go(MenuWalk.Way.Left); break;
            case Key.Right: _walk.Go(MenuWalk.Way.Right); break;
            case Key.Home or Key.PageUp: _walk.Go(MenuWalk.Way.First); break;
            case Key.End or Key.PageDown: _walk.Go(MenuWalk.Way.Last); break;
            case >= Key.A and <= Key.Z: _walk.Type(((char)('a' + (e.Key - Key.A))).ToString(), e.Timestamp / 1000.0); break;
            case >= Key.D0 and <= Key.D9: _walk.Type(((char)('0' + (e.Key - Key.D0))).ToString(), e.Timestamp / 1000.0); break;
            default: return;
        }
        e.Handled = true;
        if (_walk.At >= 0 && _walk.At < all.Count) { all[_walk.At].Focus(); all[_walk.At].BringIntoView(); }
    }

    /// <summary>What the menu is about goes away under it when the wheel is turned beside it: so does the menu.</summary>
    protected override void OnPreviewMouseWheel(MouseWheelEventArgs e)
    {
        base.OnPreviewMouseWheel(e);
        // (A submenu is a window of its own, with a wheel of its own.)
        if (e.OriginalSource is Visual v && PresentationSource.FromVisual(v) != PresentationSource.FromVisual(this)) return;
        if (!new Rect(RenderSize).Contains(e.GetPosition(this))) { e.Handled = true; IsOpen = false; }
    }
}

/// <summary>One in the row at the top of a menu. Its look is in Styles.xaml.</summary>
public sealed class FaceItem : MenuItem;

/// <summary>Lays a menu out: the faces in one row across it, and everything else under each other.</summary>
public sealed class MenuRows : Panel
{
    protected override Size MeasureOverride(Size room)
    {
        double wide = 0, tall = 0, row = 0, high = 0;
        foreach (UIElement c in InternalChildren)
        {
            c.Measure(new(room.Width, double.PositiveInfinity));
            var s = c.DesiredSize;
            if (c is FaceItem) (row, high) = (row + s.Width, Math.Max(high, s.Height));
            else (wide, tall) = (Math.Max(wide, s.Width), tall + s.Height);
        }
        return new(Math.Max(wide, row), tall + high);
    }

    protected override Size ArrangeOverride(Size size)
    {
        var faces = InternalChildren.OfType<FaceItem>().ToList();
        double y = faces.Count == 0 ? 0 : faces.Max(f => f.DesiredSize.Height), each = size.Width / Math.Max(1, faces.Count);
        for (var i = 0; i < faces.Count; i++) faces[i].Arrange(new(each * i, 0, each, y));
        foreach (UIElement c in InternalChildren)
        {
            if (c is FaceItem) continue;
            c.Arrange(new(0, y, size.Width, c.DesiredSize.Height));
            y += c.DesiredSize.Height;
        }
        return size;
    }
}
