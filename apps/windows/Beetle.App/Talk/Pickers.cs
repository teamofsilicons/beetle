using System.Reflection;
using System.Windows.Controls.Primitives;

namespace Beetle.App.Talk;

/// <summary>Every emoji as Beetle's web pages have them (web/vendor/emoji), and Silicon DM's custom ones.</summary>
public static class AllEmoji
{
    public sealed record One(string Emoji, string About, string Names, int Category, string? Image = null);
    private static readonly Lazy<(List<string> Categories, List<One> Items)> Set = new(() =>
    {
        using var s = Assembly.GetExecutingAssembly().GetManifestResourceStream("emoji.json")!;
        using var m = new MemoryStream();
        s.CopyTo(m);
        var j = J.Parse(m.ToArray()) ?? J.Null;
        return (j.Strings("categories"), j["items"].Items.Where(r => r[0].Text is { Length: > 0 }).Select(r => new One(r[0].Text!, r[1].Text ?? "", string.Join(' ', r[2].Items.Concat(r[4].Items).Select(x => x.Text)).Replace('_', ' ').ToLowerInvariant(), (int)(r[3].Number ?? 0))).ToList());
    });
    public static List<string> Categories => Set.Value.Categories;
    public static IEnumerable<One> In(int category) => Set.Value.Items.Where(i => i.Category == category);
    public static List<One> Find(string q)
    {
        var words = q.ToLowerInvariant().Split(' ', StringSplitOptions.RemoveEmptyEntries);
        return Set.Value.Items.Where(i => words.All(w => i.Names.Contains(w) || i.About.Contains(w, StringComparison.OrdinalIgnoreCase))).OrderByDescending(i => i.Names.StartsWith(q, StringComparison.OrdinalIgnoreCase)).Take(96).ToList();
    }
}

public static class Pickers
{
    private static Popup Pop(UIElement by, FrameworkElement content, double w, double h)
    {
        var p = new Popup { PlacementTarget = by, Placement = PlacementMode.Top, StaysOpen = false, AllowsTransparency = true, VerticalOffset = -6 };
        p.Child = Round(content, Skin.White, 16, new(10), Skin.Line).Wide(w).Tall(h);
        p.PreviewKeyDown += (_, e) => { if (e.Key == Key.Escape) { p.IsOpen = false; e.Handled = true; } };
        return p;
    }

    public static void Emoji(UIElement by, Action<string, string?> pick, bool stays = false)
    {
        var box = new Box { Hint = "Search emoji", MinHeight = 32 };
        var grid = new Border();
        var icons = new[] { "smiley", "hand-waving", "paw-print", "fork-knife", "soccer-ball", "airplane", "lightbulb", "heart", "flag" };
        Popup p = null!;
        void Fill_(IEnumerable<AllEmoji.One> items)
        {
            var w = new WrapPanel();
            foreach (var i in items)
            {
                var b = Tap(Ui.Emoji.Show(i.Emoji, 24, i.Image), () => { pick(i.Emoji, i.Image); if (!stays) p.IsOpen = false; }, 8, new(5)).Called(i.About.OrNull() ?? i.Emoji);
                b.ToolTip = i.About.OrNull() ?? i.Emoji;
                w.Children.Add(b);
            }
            grid.Child = w.Children.Count == 0 ? Small("No emoji like that.").Middle().Pad(20) : Scroll(w);
        }
        var tabs = Row(1);
        List<AllEmoji.One> own = [];
        void Tabs()
        {
            tabs.Children.Clear();
            if (own.Count > 0) tabs.Children.Add(IconBtn("star", "Yours", () => Fill_(own), 30, Skin.Second));
            for (var i = 0; i < AllEmoji.Categories.Count; i++) { var at = i; tabs.Children.Add(IconBtn(icons[Math.Min(i, icons.Length - 1)], AllEmoji.Categories[i], () => { box.Text = ""; Fill_(AllEmoji.In(at)); }, 30, Skin.Second)); }
        }
        Tabs();
        box.Changes(q => Fill_(q.IsBlank() ? AllEmoji.In(0) : [.. own.Where(o => o.Names.Contains(q.Trim(), StringComparison.OrdinalIgnoreCase)), .. AllEmoji.Find(q.Trim())]));
        p = Pop(by, Col(6, box, tabs, grid.Grow()), 336, 360);
        Fill_(AllEmoji.In(0));
        p.IsOpen = true;
        box.Focus();
        Here.Do(async () =>
        {
            var r = await Here.Api.Get("/api/emoji/custom");
            own = r["items"].Items.Where(x => x.Said("image") is not null).Select(x => new AllEmoji.One($":{x.S("name").Trim(':')}:", x.S("name"), x.S("name"), -1, x.S("image"))).ToList();
            if (own.Count > 0) Tabs();
        });
    }

    public static void Gif(UIElement by, Action<Gif> pick)
    {
        var box = new Box { Hint = "Search GIFs", MinHeight = 32 };
        var grid = new Border();
        Popup p = null!;
        var turn = 0;
        async void Look(string q)
        {
            var mine = ++turn;
            grid.Child ??= new Dots { HorizontalAlignment = HorizontalAlignment.Center };
            await Task.Delay(q.Length == 0 ? 0 : 280);
            if (mine != turn) return;
            try
            {
                var r = await Here.Api.Get($"/api/gifs?q={q.Trim().Enc()}");
                if (mine != turn) return;
                var w = new Wrap { Gap = 6 };
                foreach (var g in r["items"].Items.Select(x => new Gif(x)))
                {
                    var (gw, gh) = Acts.Fit(g.Width, g.Height, 156, 160);
                    w.Children.Add(Tap(new Picture(g.PreviewUrl ?? g.Url, 9, false, 320, true) { Width = 156, Height = Math.Max(70, gh * 156 / Math.Max(1, gw)) }, () => { p.IsOpen = false; pick(g); }, 9).Called(g.Title.OrNull() ?? "GIF"));
                }
                grid.Child = w.Children.Count == 0 ? Small("No GIFs like that.").Middle() : Scroll(w);
            }
            catch (ApiError e) { if (mine == turn) grid.Child = Small(e.Saying).Middle(); }
        }
        box.Changes(Look);
        p = Pop(by, Col(8, box, grid.Grow()), 352, 400);
        p.IsOpen = true;
        box.Focus();
        Look("");
    }

    private static string _pack = "";

    /// <summary>The carbon's sticker packs, one at a time. A press sends the sticker.</summary>
    public static void Sticker(UIElement by, Action<Sticker> pick)
    {
        var tabs = Row(3);
        var grid = new Border { Child = new Dots { HorizontalAlignment = HorizontalAlignment.Center } };
        Popup p = null!;
        async void Read()
        {
            try
            {
                var packs = await Here.Repo.Stickers();
                if (packs.Count == 0) { grid.Child = Small("No stickers yet.").Middle(); return; }
                void Show(StickerPack now)
                {
                    _pack = now.Id;
                    tabs.Children.Clear();
                    foreach (var x in packs) tabs.Children.Add(Tap(new Picture(x.Stickers[0].Url, 8, false, 96, true) { Width = 32, Height = 32 }, () => Show(x), 10, new(4)).Called(x.Name).With(b => b.Background = x.Id == now.Id ? Skin.Muted : Skin.Clear));
                    var w = new Wrap { Gap = 6 };
                    foreach (var s in now.Stickers) w.Children.Add(Tap(new Picture(s.Url, 8, false, 200, true) { Width = 70, Height = 70 }, () => { p.IsOpen = false; pick(s); }, 10, new(3)).Called(s.Emoji.Length > 0 ? $"Send sticker {s.Emoji}" : "Send sticker"));
                    grid.Child = Scroll(w);
                }
                Show(packs.FirstOrDefault(x => x.Id == _pack) ?? packs[0]);
            }
            catch (ApiError e) { grid.Child = Col(10, Small(e.Saying), Btn("Try again", Kind.Second, null, Read)).Middle(); }
        }
        p = Pop(by, Col(8, tabs, grid.Grow()), 352, 380);
        p.IsOpen = true;
        Read();
    }

    /// <summary>People and chats to choose from: to forward to, to add, to start with.</summary>
    public static FrameworkElement People(Func<string, Task<List<(string Id, Who Who, string Detail)>>> find, IReadOnlyCollection<string> without, Action<List<(string Id, Who Who)>> changed, string hint = "Search")
    {
        var picked = new List<(string Id, Who Who)>();
        var chips = new Wrap { Gap = 6 };
        var list = Col(0);
        var box = new Box { Hint = hint };
        var turn = 0;
        void Toggle(string id, Who w)
        {
            if (picked.RemoveAll(p => p.Id == id) == 0) picked.Add((id, w));
            chips.Children.Clear();
            foreach (var x in picked) chips.Children.Add(Tap(Round(Row(6, new Avatar(x.Who, 20), Text(x.Who.Label, 13), Icon("x", 11, Skin.Soft)), Skin.Muted, 9, new(5, 4, 8, 4)), () => { Toggle(x.Id, x.Who); Look(); }).Called($"Leave out {x.Who.Label}"));
            changed(picked);
        }
        async void Look()
        {
            var mine = ++turn;
            if (box.Text.Length > 0) await Task.Delay(140);
            if (mine != turn) return;
            List<(string, Who, string)> got;
            try { got = await find(box.Text.Trim()); } catch (ApiError e) { list.Children.Clear(); list.Children.Add(Small(e.Saying).Pad(8)); return; }
            if (mine != turn) return;
            list.Children.Clear();
            foreach (var (id, w, detail) in got.Where(g => !without.Contains(g.Item1)))
            {
                var on = picked.Any(p => p.Id == id);
                list.Children.Add(Tap(Row(10, new Avatar(w, 34), Col(0, Text(w.Label, 14.5, null, null, false), detail.IsBlank() ? null : Tiny(detail)).Grow().At(v: VerticalAlignment.Center), Icon(on ? "check-circle" : "circle", 19, on ? Skin.Accent : Skin.LineStrong)).Pad(8, 6), () => { Toggle(id, w); Look(); }).Called(w.Label));
            }
            if (list.Children.Count == 0) list.Children.Add(Small(box.Text.IsBlank() ? "Nobody here yet." : "Nobody found. An id like c:name or si:name finds anyone.").Pad(8));
        }
        box.Changes(_ => Look());
        box.Loaded += (_, _) => box.Focus();
        Look();
        return Col(8, box, chips, Scroll(list).Tall(330));
    }
}
