using System.Windows.Automation;
using System.Windows.Controls.Primitives;

namespace Beetle.App.Ui;

public enum Kind { Primary, Accent, Second, Quiet, Danger }

/// <summary>A button: a small squircle of flat colour, a step darker under the pointer and when pressed.</summary>
public class Press : Button
{
    public static readonly DependencyProperty HoverProperty = DependencyProperty.Register(nameof(Hover), typeof(Brush), typeof(Press), new(Skin.Muted));
    public static readonly DependencyProperty DownProperty = DependencyProperty.Register(nameof(Down), typeof(Brush), typeof(Press), new(Skin.Pressed));
    public static readonly DependencyProperty RadiusProperty = DependencyProperty.Register(nameof(Radius), typeof(CornerRadius), typeof(Press), new(new CornerRadius(9)));
    public Brush Hover { get => (Brush)GetValue(HoverProperty); set => SetValue(HoverProperty, value); }
    public Brush Down { get => (Brush)GetValue(DownProperty); set => SetValue(DownProperty, value); }
    public CornerRadius Radius { get => (CornerRadius)GetValue(RadiusProperty); set => SetValue(RadiusProperty, value); }

    public Press() { SetResourceReference(StyleProperty, typeof(Press)); }

    /// <summary>Lets a silicon do more here. Only a hand on the mouse or the keyboard presses it: no other program can, by any way there is.</summary>
    public bool Sure { get; init; }
    protected override System.Windows.Automation.Peers.AutomationPeer OnCreateAutomationPeer() => Sure ? new Quiet(this, System.Windows.Automation.Peers.AutomationControlType.Button) : base.OnCreateAutomationPeer();

    private object? _was;
    private bool _busy;
    /// <summary>Its words give way to moving dots, and it does not answer meanwhile.</summary>
    public bool Busy
    {
        get => _busy;
        set
        {
            if (_busy == value) return;
            _busy = value;
            if (value) { _was = Content; MinWidth = Math.Max(MinWidth, ActualWidth); Content = new Dots(Foreground) { HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center }; }
            else Content = _was;
        }
    }

    protected override void OnClick() { if (!_busy && (!Sure || Sys.Hand.Real())) base.OnClick(); }

    /// <summary>Runs something and says what went wrong, if anything did. A second press while it runs does nothing.</summary>
    public Press Does(Func<Task> what)
    {
        Click += async (_, _) =>
        {
            Busy = true;
            try { await what(); }
            catch (Exception e) when (e is ApiError or IOException or UnauthorizedAccessException or InvalidOperationException or Core.Computer.PcException) { Say.Line(e is ApiError a ? a.Saying : e.Message); }
            finally { Busy = false; }
        };
        return this;
    }
}

/// <summary>A place to type: a quiet squircle with its hint inside while it is empty.</summary>
public class Box : TextBox
{
    public static readonly DependencyProperty HintProperty = DependencyProperty.Register(nameof(Hint), typeof(string), typeof(Box), new(""));
    public static readonly DependencyProperty BareProperty = DependencyProperty.Register(nameof(Bare), typeof(bool), typeof(Box), new(false));
    public string Hint { get => (string)GetValue(HintProperty); set { SetValue(HintProperty, value); AutomationProperties.SetName(this, value); } }
    /// <summary>No ground and no edge of its own.</summary>
    public bool Bare { get => (bool)GetValue(BareProperty); set => SetValue(BareProperty, value); }

    public Box() { SetResourceReference(StyleProperty, typeof(Box)); }

    public Box Changes(Action<string> what) { TextChanged += (_, _) => what(Text); return this; }
    /// <summary>Return, or leaving the field with something new in it.</summary>
    public Box Done(Action<string> what, bool onLeave = false)
    {
        var last = Text;
        void Go() { last = Text; what(Text); }
        KeyDown += (_, e) => { if (e.Key == Key.Enter && !AcceptsReturn) { e.Handled = true; Go(); } };
        if (onLeave) LostKeyboardFocus += (_, _) => { if (Text != last) Go(); };
        return this;
    }
}

public class Switch : ToggleButton
{
    public static readonly DependencyProperty LitProperty = DependencyProperty.Register(nameof(Lit), typeof(Brush), typeof(Switch), new(Skin.Accent));
    /// <summary>Its colour while it is on.</summary>
    public Brush Lit { get => (Brush)GetValue(LitProperty); set => SetValue(LitProperty, value); }
    public Switch() { SetResourceReference(StyleProperty, typeof(Switch)); }
    /// <summary>As <see cref="Press.Sure"/>, for turning it on. Off is always one press.</summary>
    public bool Sure { get; init; }
    protected override System.Windows.Automation.Peers.AutomationPeer OnCreateAutomationPeer() => Sure ? new Quiet(this, System.Windows.Automation.Peers.AutomationControlType.CheckBox) : base.OnCreateAutomationPeer();
    protected override void OnClick() { if (!Sure || IsChecked == true || Sys.Hand.Real()) base.OnClick(); }
}

/// <summary>Read out and found like any other control, and not pressed by anything but a person.</summary>
public sealed class Quiet(FrameworkElement of, System.Windows.Automation.Peers.AutomationControlType type) : System.Windows.Automation.Peers.FrameworkElementAutomationPeer(of)
{
    protected override System.Windows.Automation.Peers.AutomationControlType GetAutomationControlTypeCore() => type;
    protected override string GetClassNameCore() => Owner.GetType().Name;
    protected override string GetItemStatusCore() => Owner is ToggleButton t ? t.IsChecked == true ? "On" : "Off" : "";
}

public sealed class SureItem : MenuItem
{
    protected override System.Windows.Automation.Peers.AutomationPeer OnCreateAutomationPeer() => new Quiet(this, System.Windows.Automation.Peers.AutomationControlType.MenuItem);
    protected override void OnClick() { if (Sys.Hand.Real()) base.OnClick(); }
}
public class Tick : CheckBox
{
    public static readonly DependencyProperty LitProperty = DependencyProperty.Register(nameof(Lit), typeof(Brush), typeof(Tick), new(Skin.Accent));
    public static readonly DependencyProperty MarkProperty = DependencyProperty.Register(nameof(Mark), typeof(Brush), typeof(Tick), new(Skin.White));
    /// <summary>Its colour while it is ticked, and that of the mark on it.</summary>
    public Brush Lit { get => (Brush)GetValue(LitProperty); set => SetValue(LitProperty, value); }
    public Brush Mark { get => (Brush)GetValue(MarkProperty); set => SetValue(MarkProperty, value); }
    public Tick() { SetResourceReference(StyleProperty, typeof(Tick)); }
}

/// <summary>Three moving dots: Beetle's "working" and "typing".</summary>
public sealed class Dots(Brush? ink = null, double size = 5) : FrameworkElement
{
    private readonly DispatcherTimer _timer = new(DispatcherPriority.Render) { Interval = TimeSpan.FromMilliseconds(33) };
    private readonly DateTime _began = DateTime.UtcNow;
    private bool _set;

    protected override Size MeasureOverride(Size s)
    {
        if (!_set)
        {
            _set = true;
            _timer.Tick += (_, _) => InvalidateVisual();
            IsVisibleChanged += (_, _) => _timer.IsEnabled = IsVisible && SystemParameters.ClientAreaAnimation;
            Unloaded += (_, _) => _timer.Stop();
            Loaded += (_, _) => _timer.IsEnabled = IsVisible && SystemParameters.ClientAreaAnimation;
        }
        return new(size * 3 + size * 1.6, size * 2.2);
    }

    protected override void OnRender(DrawingContext d)
    {
        var t = (DateTime.UtcNow - _began).TotalSeconds;
        for (var i = 0; i < 3; i++)
        {
            var phase = ((t - i * 0.16) % 1.3 + 1.3) % 1.3;
            var lift = _timer.IsEnabled && phase < 0.78 ? 0.5 - 0.5 * Math.Cos(Math.PI * phase / 0.39) : 0;
            d.PushOpacity(0.45 + 0.55 * lift);
            d.DrawEllipse(ink ?? Skin.Soft, null, new Point(size / 2 + i * size * 1.8, ActualHeight / 2 + size * 0.35 - lift * size * 0.7), size / 2, size / 2);
            d.Pop();
        }
    }
}

/// <summary>A line that fills.</summary>
public sealed class Meter_(double part, Brush? ink = null, double height = 6) : FrameworkElement
{
    private double _part = part;
    public double Value { get => _part; set { _part = value; InvalidateVisual(); } }
    protected override Size MeasureOverride(Size s) => new(double.IsInfinity(s.Width) ? 120 : s.Width, height);
    protected override void OnRender(DrawingContext d)
    {
        d.DrawRoundedRectangle(Skin.Line, null, new Rect(0, 0, ActualWidth, height), height / 2, height / 2);
        if (_part > 0) d.DrawRoundedRectangle(ink ?? Skin.Accent, null, new Rect(0, 0, Math.Max(height, ActualWidth * Math.Clamp(_part, 0, 1)), height), height / 2, height / 2);
    }
}
