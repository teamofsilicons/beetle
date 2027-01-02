using System.Runtime.InteropServices;
using System.Windows.Controls.Primitives;
using Beetle.App.Sys;

namespace Beetle.App.Ui;

/// <summary>
/// Where what floats goes: menus, submenus, pickers and tips. None of it is ever cut off: <see cref="Placing"/> (Beetle.Core)
/// says on which side it goes and how large it may be, so that all of it is on the screen, and what is in it scrolls when
/// that is less than it wants. It stays right while the window it belongs to is moved or takes another size.
/// Everything that floats goes through here. On Windows each is a window of its own: nothing in Beetle's can cut it off, and
/// the room it has is the screen without the taskbar, not Beetle's window.
/// <code>Menu(…).Open(button)   row.WithMenu(() => Menu(…))   Float.Open(popup, button, new(Placing.Side.Above, Clear: true))</code>
/// </summary>
public static class Float
{
    /// <summary>What is left free between it and the edge of the screen.</summary>
    public const double Edge = 8;

    /// <summary>For tests: another screen than the real one, in its dots.</summary>
    internal static Func<Box4, Box4>? Screen { get; set; }

    /// <summary>A menu at the button that was pressed.</summary>
    public static void Open(ContextMenu m, UIElement by, Placing.How? how = null) => Open(m, by, how ?? new(), null);

    /// <summary>A menu where the pointer is, for what was pressed with the right button. Asked for with the keyboard there is no pointer: at the thing itself.</summary>
    public static void AtPointer(ContextMenu m, UIElement by, bool keys = false) => Open(m, by, new(Gap: keys ? 6 : 2), keys ? null : Mouse.GetPosition(by));

    /// <summary>Anything else that floats.</summary>
    public static void Open(Popup p, UIElement by, Placing.How how)
    {
        var one = new One(p, (FrameworkElement)p.Child, () => by, how, p.Child is FrameworkElement { Margin: var m } ? m : new(0), new(0), x => p.HorizontalOffset = x);
        (p.PlacementTarget, p.Placement, p.CustomPopupPlacementCallback, p.AllowsTransparency) = (by, PlacementMode.Custom, one.Place, true);
        void Opened(object? s, EventArgs e) => one.Follow();
        void Closed(object? s, EventArgs e) { p.Opened -= Opened; p.Closed -= Closed; one.Done(); }
        p.Opened += Opened;
        p.Closed += Closed;
        one.Limit();
        p.IsOpen = true;
    }

    private static void Open(ContextMenu m, UIElement by, Placing.How how, Point? at)
    {
        var one = new One(m, m, () => by, how, new(0), MenuEdge, x => m.HorizontalOffset = x) { At = at };
        (m.PlacementTarget, m.Placement, m.CustomPopupPlacementCallback) = (by, PlacementMode.Custom, one.Place);
        void Opened(object s, RoutedEventArgs e) => one.Follow();
        void Closed(object s, RoutedEventArgs e) { m.Opened -= Opened; m.Closed -= Closed; one.Done(); }
        m.Opened += Opened;
        m.Closed += Closed;
        one.Limit();
        m.IsOpen = true;
    }
    /// <summary>Around a menu is its shadow, which is part of it and is not seen as such (Styles.xaml).</summary>
    private static readonly Thickness MenuEdge = new(6);

    /// <summary>The menu a thing has for the right button and the menu key. Made when it is asked for; null, there is none now.</summary>
    public static T WithMenu<T>(this T e, Func<ContextMenu?> make) where T : FrameworkElement
    {
        e.ContextMenuOpening += (_, k) => { if (k.Handled) return; k.Handled = true; if (make() is { Items.Count: > 0 } m) AtPointer(m, e, k.CursorLeft < 0); };
        return e;
    }

    // ---------- those that Styles.xaml draws ----------

    /// <summary>On the popup of a line that opens more lines.</summary>
    public static readonly DependencyProperty SubmenuProperty = DependencyProperty.RegisterAttached("Submenu", typeof(bool), typeof(Float), new PropertyMetadata(false, (o, e) =>
    {
        if (o is not Popup p || e.NewValue is not true) return;
        // Its first line is level with the one that opened it: over that are its line and what is left free in it.
        One? one = null;
        p.Placement = PlacementMode.Custom;
        p.CustomPopupPlacementCallback = (size, by, off) => (one ??= new One(p, (FrameworkElement)p.Child, () => p.TemplatedParent as UIElement, new(Placing.Side.Right, Gap: 3, Shift: -6), ((FrameworkElement)p.Child).Margin, new(0), x => p.HorizontalOffset = x)
            { Beyond = () => Make.Above<ContextMenu>(p.TemplatedParent as DependencyObject) }).Place(size, by, off);
        p.Opened += (_, _) => one?.Follow();
        p.Closed += (_, _) => one?.Leave();
    }));
    public static bool GetSubmenu(DependencyObject o) => (bool)o.GetValue(SubmenuProperty);
    public static void SetSubmenu(DependencyObject o, bool v) => o.SetValue(SubmenuProperty, v);

    /// <summary>On every tip. It is at the pointer; come with the keyboard, at what it is about.</summary>
    public static readonly DependencyProperty TipProperty = DependencyProperty.RegisterAttached("Tip", typeof(bool), typeof(Float), new PropertyMetadata(false, (o, e) =>
    {
        if (o is not ToolTip t || e.NewValue is not true) return;
        One? one = null;
        t.Placement = PlacementMode.Custom;
        t.CustomPopupPlacementCallback = (size, by, off) =>
        {
            if (one is null)
            {
                var stands = (Placing.How?)t.GetValue(StandsProperty);
                one = new One(t, t, () => t.PlacementTarget, stands ?? new(Gap: 4), new(0), new(0), x => t.HorizontalOffset = x);
                if (stands is null && t.PlacementTarget is { IsMouseOver: true } on) (one.At, one.Arrow) = (Mouse.GetPosition(on), 18);
            }
            return one.Place(size, by, off);
        };
        t.Opened += (_, _) => one?.Follow();
        t.Closed += (_, _) => { one?.Done(); one = null; };
    }));
    public static bool GetTip(DependencyObject o) => (bool)o.GetValue(TipProperty);
    public static void SetTip(DependencyObject o, bool v) => o.SetValue(TipProperty, v);

    private static readonly DependencyProperty StandsProperty = DependencyProperty.RegisterAttached("Stands", typeof(Placing.How), typeof(Float));
    /// <summary>A tip that stands at what it is about, as a card does, and not at the pointer.</summary>
    public static ToolTip Stands(this ToolTip t, Placing.How how) { t.SetValue(StandsProperty, how); return t; }

    // ---------- one of them ----------

    private static readonly List<One> Up = [];

    /// <param name="what">What opens and closes: the popup, the menu or the tip.</param>
    /// <param name="body">What is measured, and made smaller where it has to be.</param>
    /// <param name="outside">What is left free around the body, which isn't counted in its size.</param>
    /// <param name="inside">The same, where it is counted.</param>
    private sealed class One(DependencyObject what, FrameworkElement body, Func<UIElement?> by, Placing.How how, Thickness outside, Thickness inside, Action<double> nudge)
    {
        /// <summary>The pointer, as seen from what it belongs to.</summary>
        public Point? At { get; set; }
        /// <summary>How tall the pointer's arrow is, where it would lie over the words.</summary>
        public double Arrow { get; set; }
        public Func<FrameworkElement?>? Beyond { get; init; }
        private readonly (double W, double H) _own = (body.MaxWidth, body.MaxHeight);
        private Window? _in;
        private bool _odd;

        private readonly record struct Seen(double Dots, Box4 At, Box4 Room);

        /// <summary>What it belongs to and the room around that, in WPF's units. Null: that has left the window.</summary>
        private Seen? Look()
        {
            if (by() is not { } e || PresentationSource.FromVisual(e)?.CompositionTarget is not { } on) return null;
            var dots = on.TransformToDevice.M11;
            var at = At is { } p ? On(e, new(p, new Size(0, Arrow))) : On(e, new(e.RenderSize));
            var r = new Win.RECT { L = (int)at.Left, T = (int)at.Top, R = (int)Math.Ceiling(at.Right), B = (int)Math.Ceiling(at.Bottom) };
            var i = new Win.MONITORINFO { Size = Marshal.SizeOf<Win.MONITORINFO>() };
            if (!Win.GetMonitorInfoW(Win.MonitorFromRect(ref r, 2), ref i)) return null;
            var room = new Box4(i.Work.L, i.Work.T, i.Work.R, i.Work.B);
            room = Units(Screen?.Invoke(room) ?? room, dots);
            // Its shadow has to fit as well: Windows would push it back onto the screen with it.
            double Side(double a, double b) => Math.Max(Edge, a + b);
            return new(dots, Units(at, dots), new(room.Left + Side(outside.Left, inside.Left), room.Top + Side(outside.Top, inside.Top), room.Right - Side(outside.Right, inside.Right), room.Bottom - Side(outside.Bottom, inside.Bottom)));
        }

        private static Box4 On(Visual v, Rect r) { var (a, b) = (v.PointToScreen(r.TopLeft), v.PointToScreen(r.BottomRight)); return new(Math.Min(a.X, b.X), Math.Min(a.Y, b.Y), Math.Max(a.X, b.X), Math.Max(a.Y, b.Y)); }
        private static Box4 Units(Box4 b, double dots) => new(b.Left / dots, b.Top / dots, b.Right / dots, b.Bottom / dots);

        /// <summary>As large as it may be here.</summary>
        public void Limit() { if (Look() is { } s) Limit(s); }
        private void Limit(Seen s)
        {
            var (w, h) = Placing.Most(s.At, s.Room, how);
            (w, h) = (Math.Min(_own.W, w + inside.Left + inside.Right), Math.Min(_own.H, h + inside.Top + inside.Bottom));
            if (Math.Abs(body.MaxWidth - w) > 0.5 || double.IsInfinity(body.MaxWidth)) body.MaxWidth = w;
            if (Math.Abs(body.MaxHeight - h) > 0.5 || double.IsInfinity(body.MaxHeight)) body.MaxHeight = h;
        }

        /// <summary>WPF asks here each time it or what is in it takes another size. Said in dots, seen from the corner of what it belongs to.</summary>
        public CustomPopupPlacement[] Place(Size size, Size _, Point off)
        {
            // Nowhere: it stays where it is.
            if (by() is not { } e || Look() is not { } s) return [];
            Limit(s);
            Box4? beyond = Beyond?.Invoke() is { } b && PresentationSource.FromVisual(b) is not null ? Units(On(b, new(MenuEdge.Left, MenuEdge.Top, Math.Max(0, b.RenderSize.Width - MenuEdge.Left - MenuEdge.Right), Math.Max(0, b.RenderSize.Height - MenuEdge.Top - MenuEdge.Bottom))), s.Dots) : null;
            var (box, _) = Placing.Spot(size.Width / s.Dots - inside.Left - inside.Right, size.Height / s.Dots - inside.Top - inside.Bottom, s.At, s.Room, how, beyond);
            var from = e.PointToScreen(off);
            return [new(new((box.Left - outside.Left - inside.Left) * s.Dots - from.X, (box.Top - outside.Top - inside.Top) * s.Dots - from.Y), PopupPrimaryAxis.None)];
        }

        // ---------- while the window changes ----------

        public void Follow()
        {
            Leave();
            // (A submenu belongs to a line of a menu, which is in no window of Beetle's: it goes with that menu.)
            _in = by() is { } e ? Window.GetWindow(e) ?? Up.LastOrDefault()?._in : null;
            Up.Add(this);
            if (_in is null) return;
            _in.SizeChanged += Moved;
            _in.LocationChanged += Moved;
        }

        public void Leave()
        {
            Up.Remove(this);
            if (_in is null) return;
            _in.SizeChanged -= Moved;
            _in.LocationChanged -= Moved;
            _in = null;
        }

        /// <summary>Closed: the next time it may be larger.</summary>
        public void Done() { Leave(); (body.MaxWidth, body.MaxHeight) = _own; }

        // Once the window has put everything in its place.
        private void Moved(object? s, EventArgs e) => what.Dispatcher.BeginInvoke(DispatcherPriority.Loaded, () =>
        {
            if (_in is null || Look() is not { } now) return;
            Limit(now);
            body.UpdateLayout();
            // A popup looks where it belongs when it is told to be somewhere else: by nothing that can be seen.
            nudge((_odd = !_odd) ? 0.001 : 0);
        });
    }
}
