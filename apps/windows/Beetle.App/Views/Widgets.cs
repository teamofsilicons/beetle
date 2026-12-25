using Beetle.App.Sys;
using Beetle.App.Talk;

namespace Beetle.App.Views;

/// <summary>What a silicon's widget shows, and what its buttons and ticks do.</summary>
public sealed class WidgetFrom(J w) : DrawnFrom
{
    public string Key => w.S("key");
    public override int Accent => Tones.Fill(w.So("tone") ?? "blue") ?? 0x0562ef;
    private string? Link(string id) => w["buttons"].Items.FirstOrDefault(b => b.S("id") == id)?.Said("link");
    public override void Tap(Node n, string id)
    {
        if (Link(id) is { } l) { Talk.Opening.Link(l); return; }
        Here.Do(async () => { await Here.Pc.TapWidget(Key, id); });
    }
    public override void Check(Node n, bool on) => Here.Do(async () => { await Here.Pc.TickWidget(Key, n.Id, on); });
}

/// <summary>A silicon's widget kept on the desktop: a small card behind everything, in the place they put it.</summary>
public sealed class WidgetWindow : Window
{
    private static readonly Dictionary<string, WidgetWindow> All = [];
    private readonly string _key;
    private readonly Border _in = new();
    private string _is = "";

    public static bool Has(string key) => All.ContainsKey(key);
    private static J Places { get => Here.Hub.Prefs["desktop_widgets"]; set => Here.Hub.Prefs["desktop_widgets"] = value; }

    /// <summary>Those kept from before, and what changed since.</summary>
    public static void Follow()
    {
        var all = Here.Repo.SignedIn ? Here.Pc.State["widgets"].Items.ToDictionary(w => w.S("key")) : [];
        foreach (var (key, at) in Places.Fields) if (all.ContainsKey(key) && !All.ContainsKey(key)) new WidgetWindow(key, at).Show();
        foreach (var (key, w) in All.ToList()) if (all.TryGetValue(key, out var j)) w.Draw(j); else { All.Remove(key); w.Close(); }
    }

    public static void Keep(string key, string size) { Places = (Places.IsObject ? Places : J.Obj()).With(key, J.Obj(("size", size))); Follow(); }
    public static void PutAway(string key) { Places = Places.With(key, null); if (All.Remove(key, out var w)) w.Close(); }
    public static void CloseAll() { foreach (var w in All.Values.ToList()) w.Close(); All.Clear(); }

    public static (double W, double H) Size_(string size) => size switch { "small" => (190, 190), "large" => (392, 392), _ => (392, 190) };

    private WidgetWindow(string key, J at)
    {
        _key = key;
        All[key] = this;
        var size = at.Said("size") ?? "medium";
        (Width, Height) = Size_(size);
        WindowStyle = WindowStyle.None;
        AllowsTransparency = true;
        Background = Brushes.Transparent;
        ShowInTaskbar = false;
        ShowActivated = false;
        ResizeMode = ResizeMode.NoResize;
        UseLayoutRounding = true;
        FontFamily = Skin.Font;
        Title = "Widget";
        var a = SystemParameters.WorkArea;
        (Left, Top) = (Math.Clamp(at.D("x") ?? a.Right - Width - 24 - All.Count * 12, SystemParameters.VirtualScreenLeft, SystemParameters.VirtualScreenLeft + SystemParameters.VirtualScreenWidth - 80), Math.Clamp(at.D("y") ?? a.Top + 24 + All.Count * 12, SystemParameters.VirtualScreenTop, SystemParameters.VirtualScreenTop + SystemParameters.VirtualScreenHeight - 80));
        Content = _in;
        _in.Tag = size;
        SourceInitialized += (_, _) => { Native.Quiet(this); Native.Behind(this); };
        MouseLeftButtonDown += (_, e) => { if (e.ButtonState != MouseButtonState.Pressed) return; DragMove(); Native.Behind(this); Places = Places.With(key, Places[key].With("x", Left).With("y", Top)); };
        ContextMenuOpening += (_, _) => ContextMenu = Menu(Item("Small", null, () => Resize("small"), on: size == "small"), Item("Medium", null, () => Resize("medium"), on: size == "medium"), Item("Large", null, () => Resize("large"), on: size == "large"), new Separator(), Item("Take off the desktop", "x", () => PutAway(key)));
        ContextMenu = new ContextMenu();
    }

    private void Resize(string size) { Places = Places.With(_key, Places[_key].With("size", size)); All.Remove(_key); Close(); Follow(); }

    private void Draw(J w)
    {
        var sign = w.ToString();
        if (sign == _is) return;
        _is = sign;
        Title = w.S("title");
        _in.Child = WidgetPage.Look(w, (string)_in.Tag, true);
    }
}

/// <summary>The widgets silicons made, and a press to keep one on the desktop.</summary>
public static class WidgetPage
{
    public static FrameworkElement Look(J w, string size, bool shadow = false)
    {
        var (W, H) = WidgetWindow.Size_(size);
        var tree = WidgetLook.Tree(w, size);
        var ground = Tones.Ground(tree.Raw.Said("bg")) is { } g ? (Brush)Skin.Of(g) : Skin.White;
        var card = Round(Drawn.Of(tree, new WidgetFrom(w)), ground, 22, new(tree.Raw.D("pad") is not null ? 0 : 15), Skin.Line).Wide(W - 8).Tall(H - 8).With(b => { b.ClipToBounds = true; b.Margin = new(4); }).Called(w.S("title"));
        if (w.Said("link") is { } link) { card.Cursor = Cursors.Hand; card.MouseLeftButtonUp += (_, e) => { if (!e.Handled) { if (link.StartsWith("https://", StringComparison.Ordinal)) Talk.Opening.Link(link); else if (w.Said("chat") is { } key) { Here.Shell.Raise(); Here.Shell.OpenChat(key); } } }; }
        return card;
    }

    public static void Open() => Here.Shell.Sheet("Widgets", List(), 460);

    private static FrameworkElement List()
    {
        var all = Here.Pc.State["widgets"].Items;
        if (all.Count == 0) return Empty("layout", "No widgets yet", "Ask a silicon for one: “Make me a widget with today’s plan.”");
        return Col(18, [.. all.Select(w =>
        {
            var key = w.S("key");
            Press b = null!;
            b = WidgetWindow.Has(key) ? Btn("Take off the desktop", Kind.Second, null, () => { WidgetWindow.PutAway(key); Say.Line("Taken off."); b.Show(false); })
                : Btn("Keep on the desktop", Kind.Second, "push-pin", () => Menu(Item("Small", null, () => WidgetWindow.Keep(key, "small")), Item("Medium", null, () => WidgetWindow.Keep(key, "medium")), Item("Large", null, () => WidgetWindow.Keep(key, "large"))).Open(b));
            return (UIElement)Col(8, Look(w, "medium").Left(), Row(8, Small($"{w.S("title")} · {w["silicon"].Said("name") ?? w.S("handle")}", null, false).Grow(), b));
        })]);
    }
}
