using System.Windows.Media.Imaging;

namespace Beetle.App.Talk;

/// <summary>A group's picture: a photo, an emoji on a colour, or one of Beetle's creatures. The same choices in every Beetle app (web/group.js pictureDialog).</summary>
public static class GroupPicture
{
    private const int Side = 512;

    /// <param name="change">Takes Beetle's answer once it came, and draws the group from it.</param>
    /// <param name="remove">The same, for taking the picture away.</param>
    public static void Open(Core.Chat c, Func<Task<J>, Task> change, Func<Task<J>, Task> remove)
    {
        var at = $"/api/chats/{c.Cid!.Enc()}/picture";
        var (face, tabs, body) = (new Border { HorizontalAlignment = HorizontalAlignment.Center }, new System.Windows.Controls.Primitives.UniformGrid { Rows = 1 }, new Border { MinHeight = 196 });
        (byte[] Data, string Mime)? photo = null;
        var (kind, emoji, colour) = ("photo", GroupArt.Emoji[0], GroupArt.ColourOf(c.Cid!));
        List<string> seeds = [.. Enumerable.Range(0, 8).Select(_ => Creature.NewSeed())];
        var seed = seeds[0];
        ISheet s = null!;
        Press save = null!;
        static FrameworkElement Made(string seed, double size) => new Avatar(new Who("si:creature", "", null, "silicon", null, seed), size);
        static FrameworkElement Drawn(string e, double size) => new Image { Source = Emoji.Get(e, (int)(size * 2)), Width = size, Height = size };

        void Face()
        {
            face.Child = kind switch
            {
                "emoji" => Round(Drawn(emoji, 78).At(HorizontalAlignment.Center, VerticalAlignment.Center), Skin.Of(GroupArt.Colours[colour].Rgb), 32).Wide(112).Tall(112),
                "made" => Made(seed, 112),
                _ when photo is { } p => Round(null, new ImageBrush(Pictures.Decode(p.Data, 336)) { Stretch = Stretch.UniformToFill }, 32).Wide(112).Tall(112),
                _ => new Avatar(c.Who with { Pfp = c.Info?.Pfp }, 112),
            };
            save.IsEnabled = kind != "photo" || photo is not null;
        }
        void Take((byte[], string)? p) { if (p is null) return; photo = p; Show(); }

        FrameworkElement Photo()
        {
            var b = Tap(Col(5, Icon("image", 24, Skin.AccentStrong).Middle(), Text(photo is null ? "Choose a photo" : "Choose another photo", 14.5, null, FontWeights.Medium, false).Middle(), Small("or drop one here").Middle()).At(HorizontalAlignment.Center, VerticalAlignment.Center), () => Take(Photos.Choose()), 12).Tall(130);
            b.Background = Skin.Muted;
            b.Hover = Skin.Pressed;
            b.AllowDrop = true;
            b.Drop += (_, e) => { e.Handled = true; if (e.Data.GetData(DataFormats.FileDrop) is string[] { Length: > 0 } files) Here.Do(() => { Take(Photos.Made(files[0])); return Task.CompletedTask; }); };
            return b;
        }
        FrameworkElement Emojis()
        {
            var colours = new System.Windows.Controls.Primitives.UniformGrid { Rows = 1 };
            foreach (var (i, x) in GroupArt.Colours.Select((x, i) => (i, x)))
                colours.Children.Add(Tap(Round(Round(null, Skin.Of(x.Rgb), 14, null, Skin.LineStrong).Wide(28).Tall(28), null, 18, new(3), i == colour ? Skin.Accent : Skin.Clear).Middle(), () => { colour = i; Show(); }, 18).Tip(char.ToUpperInvariant(x.Name[0]) + x.Name[1..]));
            var all = new System.Windows.Controls.Primitives.UniformGrid { Columns = 8 };
            foreach (var e in GroupArt.Emoji) all.Children.Add(Tap(Drawn(e, 30).Pad(3), () => { emoji = e; Show(); }, 9).With(b => { if (e == emoji) b.Background = Skin.AccentSoft; }).Called(e));
            var any = new Box { Hint = "Any emoji" };
            any.Changes(t => { if (Emoji.Split(t).LastOrDefault(p => p.Emoji).Text is { } e) { emoji = e; Face(); } });
            return Col(10, colours, all, any);
        }
        FrameworkElement Creatures()
        {
            var all = new System.Windows.Controls.Primitives.UniformGrid { Columns = 4 };
            foreach (var x in seeds) all.Children.Add(Tap(Round(Made(x, 58), null, 20, new(3), x == seed ? Skin.Accent : Skin.Clear).Middle(), () => { seed = x; Show(); }, 20).Called("A creature"));
            return Col(10, all, Btn("Show others", Kind.Second, "shuffle", () => { seeds = [.. Enumerable.Range(0, 8).Select(_ => Creature.NewSeed())]; seed = seeds[0]; Show(); }).Middle());
        }
        void Show()
        {
            tabs.Children.Clear();
            foreach (var (k, w) in new[] { ("photo", "Photo"), ("emoji", "Emoji"), ("made", "Creature") })
                tabs.Children.Add(Btn(w, Kind.Quiet, null, () => { kind = k; Show(); }).With(b => { b.MinHeight = 30; if (k == kind) b.Background = b.Hover = Skin.White; }));
            body.Child = kind switch { "emoji" => Emojis(), "made" => Creatures(), _ => Photo() };
            Face();
        }

        save = Btn("Save", Kind.Accent).Does(async () =>
        {
            async Task Put(byte[] data, string mime) { using var m = new MemoryStream(data); await change(Here.Api.Upload(at, mime, "picture", m, method: "PUT")); }
            if (kind == "made") await change(Here.Api.Post(at, J.Obj(("seed", seed))));
            else if (kind == "photo" && photo is { } p) await Put(p.Data, p.Mime);
            else if (kind == "emoji") { if (On(emoji, GroupArt.Colours[colour].Rgb) is not { } png) { Say.Line("That picture could not be made."); return; } await Put(png, "image/png"); }
            s.Close();
        });
        Show();
        s = Here.Shell.Sheet("Group picture", Col(14, face, Round(tabs, Skin.Muted, 11, new(3)), body,
            Row(8, c.Info?.Pfp.IsBlank() != false ? null : Btn("Remove", Kind.Quiet).Does(async () => { await remove(Here.Api.Delete(at)); s.Close(); }), new Border().Grow(), Btn("Cancel", Kind.Second, null, () => s.Close()), save)), 420);
    }

    /// <summary>An emoji in the middle of its colour, a little over half as tall as the picture: a PNG.</summary>
    private static byte[]? On(string emoji, int rgb)
    {
        // Emoji.Get leaves a margin round what it draws.
        const int box = (int)(Side * 0.52 / 0.74);
        if (Emoji.Get(emoji, box) is not { } e) return null;
        var v = new DrawingVisual();
        using (var d = v.RenderOpen()) { d.DrawRectangle(Skin.Of(rgb), null, new Rect(0, 0, Side, Side)); d.DrawImage(e, new Rect((Side - box) / 2.0, (Side - box) / 2.0, box, box)); }
        var flat = new RenderTargetBitmap(Side, Side, 96, 96, PixelFormats.Pbgra32);
        flat.Render(v);
        using var m = new MemoryStream();
        new PngBitmapEncoder { Frames = { BitmapFrame.Create(flat) } }.Save(m);
        return m.ToArray();
    }
}
