using System.Windows.Automation;
using System.Windows.Media.Animation;

namespace Beetle.App.Ui;

/// <summary>Who someone is: their photo, a silicon's creature, or a carbon's first letters. With a dot for how they are.</summary>
public sealed class Avatar : FrameworkElement
{
    private Who _who;
    private readonly double _size;
    private ImageSource? _photo;
    private string? _asked;
    private Brush? _dot;

    private readonly Hub? _of;

    /// <param name="who">Who it is.</param>
    /// <param name="size">How large.</param>
    /// <param name="of">The account that knows them, when it isn't the one in use.</param>
    public Avatar(Who who, double size = 40, Hub? of = null)
    {
        (_who, _of) = (who, of);
        _size = size;
        Width = Height = size;
        VerticalAlignment = VerticalAlignment.Center;
        SnapsToDevicePixels = true;
        AutomationProperties.SetName(this, who.Label);
        Loaded += (_, _) => { Ask(); Breathe(true); };
        Unloaded += (_, _) => Breathe(false);
        Ask();
    }

    public Who Who { get => _who; set { if (_who == value) return; _who = value; _photo = null; _asked = null; Ask(); InvalidateVisual(); } }
    /// <summary>A small mark at its corner: here, stopped.</summary>
    public Brush? Dot { get => _dot; set { if (_dot == value) return; _dot = value; InvalidateVisual(); } }

    /// <summary>How a silicon is: its mark, and at work what it does, as its tip. The mark is blue then and breathes, unless Windows' animations are off.</summary>
    public void State(Brush? dot, Doing? doing)
    {
        ToolTip = doing?.Say;
        if (doing is null) { Breathe(false); _blue = null; Dot = dot; return; }
        if (_blue is not null) return;
        Dot = _blue = Skin.Accent.CloneCurrentValue();
        Breathe(true);
    }

    // Its own, so that it can move while the others stay. Still while it isn't on screen.
    private Brush? _blue;
    private void Breathe(bool on)
    {
        if (_blue is null || on && (!IsLoaded || !SystemParameters.ClientAreaAnimation)) return;
        if (!on) { _blue.BeginAnimation(Brush.OpacityProperty, null); return; }
        var breath = new DoubleAnimation(1, 0.35, TimeSpan.FromSeconds(1.1)) { AutoReverse = true, RepeatBehavior = RepeatBehavior.Forever, EasingFunction = new SineEase { EasingMode = EasingMode.EaseInOut } };
        // Slow enough for few frames: a list of them costs next to nothing.
        Timeline.SetDesiredFrameRate(breath, 15);
        _blue.BeginAnimation(Brush.OpacityProperty, breath);
    }
    /// <summary>Whether its mark says that it is at work, and whether that mark moves.</summary>
    internal (bool At, bool Moves) Works => (_blue is not null, _blue?.HasAnimatedProperties == true);

    private double Radius => _size * 0.29;

    private async void Ask()
    {
        if (_who.Photo is not { } url || _asked == url) return;
        _asked = url;
        var px = (int)(_size * 2.5);
        _photo = Pictures.Now(url, px, _of);
        if (_photo is not null) { InvalidateVisual(); return; }
        var got = await Pictures.Get(url, px, _of);
        if (_asked != url || got is null) return;
        _photo = got;
        InvalidateVisual();
    }

    protected override Size MeasureOverride(Size s) => new(_size, _size);

    private static readonly int[] Grounds = [0xE8EDFE, 0xE6F4EC, 0xFBEFE0, 0xF4E9FB, 0xFCE8EC, 0xE4F2F6];

    protected override void OnRender(DrawingContext d)
    {
        var all = new Rect(0, 0, _size, _size);
        if (_photo is { } p)
        {
            d.PushClip(new RectangleGeometry(all, Radius, Radius));
            var k = Math.Max(_size / p.Width, _size / p.Height);
            d.DrawImage(p, new Rect((_size - p.Width * k) / 2, (_size - p.Height * k) / 2, p.Width * k, p.Height * k));
            d.Pop();
        }
        else if (_who.IsSilicon) Draw(d, Creature.For(_who.Creature), _size, Radius);
        else if (_who.IsGroup)
        {
            d.DrawRoundedRectangle(Skin.Muted, null, all, Radius, Radius);
            Letters(d, Skin.Glyph("users-three"), Skin.Icons, _size * 0.5, Skin.Soft, FontWeights.Normal);
        }
        else
        {
            var n = 0;
            foreach (var c in _who.Id) n = unchecked(n * 31 + c);
            d.DrawRoundedRectangle(Skin.Of(Grounds[(n & 0x7fffffff) % Grounds.Length]), null, all, Radius, Radius);
            Letters(d, _who.Initials, Skin.Font, _size * 0.38, Skin.Second, FontWeights.SemiBold);
        }
        if (_dot is not null)
        {
            var r = Math.Max(4, _size * 0.13);
            var at = new Point(_size - r * 0.8, _size - r * 0.8);
            d.DrawEllipse(Skin.White, null, at, r + 1.8, r + 1.8);
            d.DrawEllipse(_dot, null, at, r, r);
        }
    }

    private void Letters(DrawingContext d, string text, FontFamily font, double size, Brush ink, FontWeight weight)
    {
        var f = new FormattedText(text, System.Globalization.CultureInfo.CurrentCulture, FlowDirection.LeftToRight, new Typeface(font, FontStyles.Normal, weight, FontStretches.Normal), size, ink, VisualTreeHelper.GetDpi(this).PixelsPerDip);
        d.DrawText(f, new Point((_size - f.Width) / 2, (_size - f.Height) / 2));
    }

    /// <summary>A creature, its cells whole pixels so that they stay sharp.</summary>
    public static void Draw(DrawingContext d, Creature.Look look, double size, double radius)
    {
        d.DrawRoundedRectangle(Skin.Of(look.Wash.R << 16 | look.Wash.G << 8 | look.Wash.B), null, new Rect(0, 0, size, size), radius, radius);
        double inset = size * 0.12, cell = (size - inset * 2) / look.Size;
        var g = new GuidelineSet();
        for (var i = 0; i <= look.Size; i++) { g.GuidelinesX.Add(inset + i * cell); g.GuidelinesY.Add(inset + i * cell); }
        d.PushGuidelineSet(g);
        foreach (var c in look.Cells) d.DrawRectangle(Skin.Of(c.Color.R << 16 | c.Color.G << 8 | c.Color.B), null, new Rect(inset + (c.Col - look.Left) * cell, inset + (c.Row - look.Top) * cell, cell + 0.35, cell + 0.35));
        d.Pop();
    }
}
