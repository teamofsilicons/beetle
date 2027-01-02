namespace Beetle.App.Talk;

/// <summary>What ":smi" finds, right above the box: one row of emoji, as many as fit, the rest by scrolling sideways. Without names: that of the one Enter takes stands small under it.</summary>
public sealed class EmojiStrip : Border
{
    private const double Side = 38, Size = 23;
    private readonly Flex _row = Row(2);
    private readonly ScrollViewer _along;
    private readonly TextBlock _name = Tiny("").Pad(9, 1, 9, 3);
    private readonly Action<Suggestion> _take;
    private readonly Action<int> _mark;
    private IReadOnlyList<Suggestion> _all = [];
    private Point _mouse;

    public EmojiStrip(Action<Suggestion> take, Action<int> mark)
    {
        (_take, _mark) = (take, mark);
        _along = new ScrollViewer { Content = _row, HorizontalScrollBarVisibility = ScrollBarVisibility.Hidden, VerticalScrollBarVisibility = ScrollBarVisibility.Disabled, Focusable = false, PanningMode = PanningMode.HorizontalOnly };
        // The wheel goes along the row.
        _along.PreviewMouseWheel += (_, e) => { _along.ScrollToHorizontalOffset(_along.HorizontalOffset - e.Delta); e.Handled = true; };
        (Background, BorderBrush, BorderThickness, CornerRadius, Padding, Margin) = (Skin.White, Skin.Line, new(1), new(14), new(4, 4, 4, 2), new(0, 0, 0, 6));
        Child = Col(0, _along, _name);
        Visibility = Visibility.Collapsed;
        this.Id("emoji-strip").Called("Emoji");
    }

    /// <param name="fresh">Another search: the pointer, where it happens to rest, marks nothing in it.</param>
    public void Show(IReadOnlyList<Suggestion> all, int picked, bool fresh)
    {
        if (fresh || !ReferenceEquals(all, _all))
        {
            _all = all;
            _mouse = Mouse.GetPosition(this);
            _row.Children.Clear();
            for (var i = 0; i < all.Count; i++)
            {
                var (x, at) = (all[i], i);
                var b = Tap(Emoji.Show(x.Id, Size, x.Image).With(e => { e.HorizontalAlignment = HorizontalAlignment.Center; e.VerticalAlignment = VerticalAlignment.Center; }), () => _take(x)).Wide(Side).Tall(Side).Tip(x.Title).Called(x.Title.Trim(':').Replace('_', ' '));
                b.Focusable = false;
                b.MouseMove += (_, e) => { if (e.GetPosition(this) == _mouse) return; _mouse = e.GetPosition(this); _mark(at); Mark(at, false); };
                _row.Children.Add(b);
            }
            _along.ScrollToHorizontalOffset(0);
        }
        Mark(picked, true);
    }

    private void Mark(int at, bool follow)
    {
        for (var i = 0; i < _row.Children.Count; i++) ((Press)_row.Children[i]).Background = i == at ? Skin.Muted : Skin.Clear;
        if (at >= _all.Count) return;
        _name.Text = _all[at].Title;
        if (!follow) return;
        var left = at * (Side + 2);
        if (left < _along.HorizontalOffset) _along.ScrollToHorizontalOffset(left); else if (left + Side > _along.HorizontalOffset + _along.ViewportWidth && _along.ViewportWidth > 0) _along.ScrollToHorizontalOffset(left + Side - _along.ViewportWidth);
    }
}
