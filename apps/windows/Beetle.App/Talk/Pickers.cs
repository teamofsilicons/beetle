using System.Windows.Controls.Primitives;

namespace Beetle.App.Talk;

/// <summary>One kind of thing the picker has: its tab, and what is under it. That is given a way to close the picker.</summary>
public sealed record Kinds(string Id, string Words, Func<Action, FrameworkElement> Show);

public static class Pickers
{
    private static string _left = "", _pack = "";
    /// <summary>The pack the stickers open at next.</summary>
    public static void OpenAt(StickerPack p) => _pack = p.Id;

    /// <summary>Emoji, GIFs and stickers side by side, as far as they are there. It opens at <paramref name="at"/>, or where it was left.</summary>
    /// <param name="right">Its right side is that of what it belongs to, else its left.</param>
    public static Popup? Open(UIElement by, IReadOnlyList<Kinds> kinds, string? at = null, bool right = true)
    {
        if (kinds.Count == 0 || JustShut(by)) return null;
        const double w = 352;
        var (tabs, body) = (Row(2), new Border());
        var p = new Popup { PlacementTarget = by, Placement = PlacementMode.Top, StaysOpen = false, AllowsTransparency = true, VerticalOffset = -8, HorizontalOffset = right ? by.RenderSize.Width - w : 0 };
        void To(Kinds k)
        {
            if (kinds.Count > 1) _left = k.Id;
            tabs.Children.Clear();
            foreach (var x in kinds) tabs.Children.Add(Btn(x.Words, Kind.Quiet, null, () => { if (x != k) To(x); }).With(b => { b.MinHeight = 30; b.Padding = new(12, 0, 12, 0); if (x == k) b.Background = b.Hover = Skin.White; }).Id("pick-" + x.Id));
            body.Child = k.Show(() => p.IsOpen = false);
            // Where nothing is typed, the keyboard is on its tab: Esc and the arrows are for the picker.
            p.Later(() => { if (p.IsOpen && !body.IsKeyboardFocusWithin) tabs.Children.OfType<Press>().ElementAtOrDefault(kinds.ToList().IndexOf(k))?.Focus(); }, DispatcherPriority.ContextIdle);
        }
        To(kinds.FirstOrDefault(k => k.Id == (at ?? _left)) ?? kinds[0]);
        p.Child = Round(Col(8, kinds.Count > 1 ? Round(tabs, Skin.Muted, 12, new(3)).Left() : null, body.Grow()), Skin.White, 16, new(10), Skin.Line).Wide(w).Tall(kinds.Count > 1 ? 420 : 380).Id("picker");
        p.PreviewKeyDown += (_, e) => { if (e.Key == Key.Escape) { p.IsOpen = false; e.Handled = true; } };
        p.ShutWith(Popup.IsOpenProperty, by);
        p.IsOpen = true;
        return p;
    }

    private static Box Search(string hint) => new Box { Hint = hint, MinHeight = 32 }.With(b => b.Loaded += (_, _) => b.Focus());

    /// <summary>One emoji for something that is there already: a reaction.</summary>
    public static void Emoji(UIElement by, Action<string, string?> pick) => Open(by, [new("emoji", "Emoji", shut => AllEmoji((e, image) => { pick(e, image); shut(); }))], null, false);

    public static FrameworkElement AllEmoji(Action<string, string?> pick)
    {
        var box = Search("Search emoji");
        var grid = new Border();
        var icons = new[] { "smiley", "hand-waving", "paw-print", "fork-knife", "soccer-ball", "airplane", "lightbulb", "heart", "flag" };
        void Fill_(IEnumerable<Emojis.One> items)
        {
            var w = new WrapPanel();
            foreach (var i in items)
            {
                var b = Tap(Ui.Emoji.Show(i.Emoji, 24, i.Image), () => pick(i.Emoji, i.Image), 8, new(5)).Called(i.About.OrNull() ?? i.Emoji);
                b.ToolTip = i.Names.Count > 0 ? $":{i.Name}:" : i.About;
                w.Children.Add(b);
            }
            grid.Child = w.Children.Count == 0 ? Small("No emoji like that.").Middle().Pad(20) : Scroll(w);
        }
        var tabs = Row(1);
        void Tabs()
        {
            tabs.Children.Clear();
            if (Here.Repo.OwnEmoji.Count > 0) tabs.Children.Add(IconBtn("star", "Yours", () => { box.Text = ""; Fill_(Here.Repo.OwnEmoji); }, 30, Skin.Second));
            for (var i = 0; i < Emojis.Categories.Count; i++) { var at = i; tabs.Children.Add(IconBtn(icons[Math.Min(i, icons.Length - 1)], Emojis.Categories[i], () => { box.Text = ""; Fill_(Emojis.In(at)); }, 30, Skin.Second)); }
        }
        Tabs();
        box.Changes(q => Fill_(q.IsBlank() ? Emojis.In(0) : [.. Here.Repo.OwnEmoji.Where(o => o.Name.Contains(q.Trim(), StringComparison.OrdinalIgnoreCase)), .. Emojis.Find(q.Trim())]));
        Fill_(Emojis.In(0));
        Here.Do(async () => { await Here.Repo.ReadOwnEmoji(true); Tabs(); });
        return Col(6, box, tabs, grid.Grow());
    }

    public static FrameworkElement Gifs(Action<Gif> pick)
    {
        var box = Search("Search GIFs");
        var grid = new Border();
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
                // Two columns, each as long as its pictures are: the next one goes under the shorter.
                var (one, two) = (Col(6), Col(6));
                var (left, right) = (0d, 0d);
                foreach (var g in r["items"].Items.Select(x => new Gif(x)))
                {
                    var (gw, gh) = Acts.Fit(g.Width, g.Height, 156, 160);
                    var tall = Math.Max(70, gh * 156 / Math.Max(1, gw));
                    var to = left <= right ? one : two;
                    if (to == one) left += tall; else right += tall;
                    to.Children.Add(Tap(new Picture(g.PreviewUrl ?? g.Url, 9, false, 320, true) { Width = 156, Height = tall }, () => pick(g), 9).Called(g.Title.OrNull() ?? "GIF"));
                }
                grid.Child = one.Children.Count == 0 ? Small("No GIFs like that.").Middle() : Scroll(Row(6, one.Top(), two.Top()));
            }
            catch (ApiError e) { if (mine == turn) grid.Child = Small(e.Saying).Middle(); }
        }
        box.Changes(Look);
        Look("");
        return Col(8, box, grid.Grow(), Tiny("Powered by GIPHY").Middle());
    }

    /// <summary>The carbon's sticker packs, one at a time. A press sends the sticker.</summary>
    /// <param name="ask">Opens a sheet of its own: a new sticker (null), or the pack with this id.</param>
    public static FrameworkElement Stickers(Action<Sticker> pick, Action<string?> ask)
    {
        var tabs = Row(3);
        var grid = new Border { Child = new Dots { HorizontalAlignment = HorizontalAlignment.Center } };
        async void Read()
        {
            try
            {
                var packs = await Here.Repo.Stickers();
                var can = Here.Repo.Features.StickerPacks;
                Press More(string icon, string words, string? id) => Tap(Col(4, Icon(icon, 20, Skin.Second), Tiny(words).Middle()).At(v: VerticalAlignment.Center), () => ask(id), 10).Wide(76).Tall(76).Called(words);
                if (packs.Count == 0) { grid.Child = Col(8, Small("No stickers yet.").Middle(), can ? More("plus", "New", null).Middle() : null); return; }
                void Show(StickerPack now)
                {
                    _pack = now.Id;
                    tabs.Children.Clear();
                    foreach (var x in packs) tabs.Children.Add(Tap(new Picture(x.Stickers[0].Url, 8, false, 96, true) { Width = 32, Height = 32 }, () => Show(x), 10, new(4)).Called(x.Name).With(b => b.Background = x.Id == now.Id ? Skin.Muted : Skin.Clear));
                    var w = new Wrap { Gap = 6 };
                    foreach (var s in now.Stickers) w.Children.Add(Tap(new Picture(s.Url, 8, false, 200, true) { Width = 70, Height = 70 }, () => pick(s), 10, new(3)).Called(s.Emoji.Length > 0 ? $"Send sticker {s.Emoji}" : "Send sticker"));
                    if (can) { w.Children.Add(More("plus", "New", null)); w.Children.Add(More(now.Mine ? "pencil-simple" : "info", now.Mine ? "Edit pack" : "This pack", now.Id)); }
                    grid.Child = Scroll(w);
                }
                Show(packs.FirstOrDefault(x => x.Id == _pack) ?? packs[0]);
            }
            catch (ApiError e) { grid.Child = Col(10, Small(e.Saying), Btn("Try again", Kind.Second, null, Read)).Middle(); }
        }
        Read();
        return Col(8, tabs, grid.Grow());
    }

    /// <summary>People and chats to choose from: to forward to, to add, to start with.</summary>
    public static FrameworkElement People(Func<string, Task<List<(string Id, Who Who, string Detail)>>> find, IReadOnlyCollection<string> without, Action<List<(string Id, Who Who)>> changed, string hint = "Search", double tall = 330)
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
        return Col(8, box, chips, Scroll(list).Tall(tall));
    }
}
