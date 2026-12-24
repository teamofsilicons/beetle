namespace Beetle.App.Ui;

/// <summary>Things in a line with a gap between them. One marked to grow takes the room that is left.</summary>
public sealed class Flex : Panel
{
    public bool Down { get; init; }
    public double Gap { get; init; }

    public static readonly DependencyProperty GrowProperty = DependencyProperty.RegisterAttached("Grow", typeof(bool), typeof(Flex), new FrameworkPropertyMetadata(false, FrameworkPropertyMetadataOptions.AffectsParentMeasure));
    public static bool GetGrow(DependencyObject o) => (bool)o.GetValue(GrowProperty);
    public static void SetGrow(DependencyObject o, bool v) => o.SetValue(GrowProperty, v);

    private double Main(Size s) => Down ? s.Height : s.Width;
    private double Cross(Size s) => Down ? s.Width : s.Height;
    private Size Make(double main, double cross) => Down ? new(cross, main) : new(main, cross);
    private List<UIElement> Shown => InternalChildren.Cast<UIElement>().Where(c => c.Visibility != Visibility.Collapsed).ToList();

    protected override Size MeasureOverride(Size room)
    {
        var list = Shown;
        foreach (UIElement c in InternalChildren) if (c.Visibility == Visibility.Collapsed) c.Measure(room);
        double gaps = Gap * Math.Max(0, list.Count - 1), used = gaps, cross = 0;
        foreach (var c in list.Where(c => !GetGrow(c)))
        {
            c.Measure(Make(Math.Max(0, Main(room) - used), Cross(room)));
            used += Main(c.DesiredSize);
            cross = Math.Max(cross, Cross(c.DesiredSize));
        }
        var grow = list.Where(GetGrow).ToList();
        foreach (var c in grow)
        {
            c.Measure(Make(double.IsInfinity(Main(room)) ? double.PositiveInfinity : Math.Max(0, Main(room) - used) / grow.Count, Cross(room)));
            cross = Math.Max(cross, Cross(c.DesiredSize));
        }
        used += grow.Sum(c => Main(c.DesiredSize));
        return Make(Math.Min(used, Main(room)), Math.Min(cross, Cross(room)));
    }

    protected override Size ArrangeOverride(Size size)
    {
        var list = Shown;
        var fixedMain = list.Where(c => !GetGrow(c)).Sum(c => Main(c.DesiredSize)) + Gap * Math.Max(0, list.Count - 1);
        var grow = list.Count(GetGrow);
        var each = grow == 0 ? 0 : Math.Max(0, Main(size) - fixedMain) / grow;
        double at = 0;
        foreach (var c in list)
        {
            var m = GetGrow(c) ? each : Main(c.DesiredSize);
            c.Arrange(Down ? new Rect(0, at, size.Width, m) : new Rect(at, 0, m, size.Height));
            at += m + Gap;
        }
        return size;
    }
}

/// <summary>Things in a line that goes on to the next when it is full, from the left or the right.</summary>
public sealed class Wrap : Panel
{
    public double Gap { get; init; } = 6;
    public bool Right { get; init; }

    private List<List<UIElement>> Rows(double width)
    {
        var rows = new List<List<UIElement>> { new() };
        double x = 0;
        foreach (UIElement c in InternalChildren)
        {
            if (c.Visibility == Visibility.Collapsed) continue;
            var w = c.DesiredSize.Width;
            if (x > 0 && x + w > width + 0.5) { rows.Add([]); x = 0; }
            rows[^1].Add(c);
            x += w + Gap;
        }
        return rows;
    }

    protected override Size MeasureOverride(Size room)
    {
        foreach (UIElement c in InternalChildren) c.Measure(new Size(room.Width, double.PositiveInfinity));
        var rows = Rows(room.Width).Where(r => r.Count > 0).ToList();
        return new(rows.Select(r => r.Sum(c => c.DesiredSize.Width) + Gap * (r.Count - 1)).DefaultIfEmpty(0).Max(), rows.Sum(r => r.Max(c => c.DesiredSize.Height)) + Gap * Math.Max(0, rows.Count - 1));
    }

    protected override Size ArrangeOverride(Size size)
    {
        double y = 0;
        foreach (var r in Rows(size.Width).Where(r => r.Count > 0))
        {
            var h = r.Max(c => c.DesiredSize.Height);
            var x = Right ? size.Width - r.Sum(c => c.DesiredSize.Width) - Gap * (r.Count - 1) : 0;
            foreach (var c in r) { c.Arrange(new Rect(x, y + (h - c.DesiredSize.Height) / 2, c.DesiredSize.Width, c.DesiredSize.Height)); x += c.DesiredSize.Width + Gap; }
            y += h + Gap;
        }
        return size;
    }
}
