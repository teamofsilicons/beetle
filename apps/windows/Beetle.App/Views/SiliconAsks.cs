namespace Beetle.App.Views;

/// <summary>
/// A silicon asks for a new silicon (<see cref="SiliconAsks"/>): its row among the Requests, and everything the new one
/// would be, with the answer. Every word of it is Beetle's or shown as plain text: nothing in it is drawn or opened.
/// </summary>
public static class Asked
{
    private static SiliconAsks Asks => Here.Hub.Asks;
    /// <summary>Where they are: what is made for them opens only if they are still there.</summary>
    private static string Place => Here.Shell.Chat is { } c ? c.Chat.Key : Here.Shell.At;

    /// <summary>What was asked for is made, or stopped on the way, in any of the accounts here.</summary>
    public static async void Done(Hub of, SiliconAsk a, string from)
    {
        if (a.Handle is not { } h) return;
        if (a.Stopped) { Say.Line($"{a.Title}. {a.Says}", "Open", () => { Here.Accounts.Use(of); Here.Shell.Go("new/" + h); }); return; }
        await of.Repo.LoadRail();
        _ = of.Repo.LoadSilicons();
        if (of == Here.Hub && of.Foreground && Place == from) { Say.Line($"{a.Who.Label} is live. Say hello."); Here.Shell.OpenChat("s:" + h); }
        else Say.Line($"{Here.Accounts.With(a.Who.Label, of)} is live.", "Open", () => Here.Shell.OpenChat("s:" + h, of));
    }

    /// <summary>What they asked their organization for was answered by one of its owners or admins.</summary>
    public static void Told(Hub of, SiliconAsk a)
    {
        if (a is { State: "made", Handle: { } h }) { _ = of.Repo.LoadRail(); Say.Line($"{Here.Accounts.With(a.Who.Label, of)} is ready.", "Open", () => Here.Shell.OpenChat("s:" + h, of)); }
        else if (a.State == "declined") Say.Line($"{a.Answered ?? "An owner or admin"} said no to {Here.Accounts.With(a.Who.Label, of)}.", "See", () => { Here.Accounts.Use(of); Here.Shell.Go("org/silicons"); });
    }

    /// <summary>A yes to a silicon: only a hand presses it, no program a silicon runs on this PC.</summary>
    public static Press Yes(string words) => new Press { Sure = true, Background = Skin.Primary, Hover = Skin.B(0x303030), Down = Skin.PrimaryDown, Foreground = Skin.White, Padding = new(14, 0, 14, 0), MinHeight = 34, Content = Text(words, 14, Skin.White, FontWeights.Medium, false).Middle() }.Called(words);

    // ---------- in the list ----------

    /// <summary>What goes on top of the list: those that wait, and, among the Requests, the silicons that can't ask any more.</summary>
    public static IEnumerable<(string Key, string Is, Func<UIElement> Row)> Rows(bool all, bool requests, string q)
    {
        if (!all && !requests) yield break;
        foreach (var a in Asks.Waiting.Where(a => q.Length == 0 || $"{a.By.Label} {a.Wish.Label}".Contains(q, StringComparison.CurrentCultureIgnoreCase)).ToList()) yield return ("a:" + a.Id, $"{a}|{When.Short(a.At)}", () => Row_(a));
        if (requests && q.Length == 0) foreach (var w in Asks.Blocked) yield return ("b:" + w.Id, w.Label, () => Blocked(w));
    }

    private static FrameworkElement Row_(SiliconAsk a) => Tap(Row(10, new Avatar(a.By, 36),
        Col(1, Row(5, Text(a.By.Label, 14, null, FontWeights.SemiBold, false).Grow(), Tiny(When.Short(a.At))), Row(6, Small($"Asks to make {a.Wish.Label}", Skin.Second, false).Grow(), Badge("New", Skin.AccentStrong, Skin.AccentSoft))).Grow().At(v: VerticalAlignment.Center)).Pad(8, 0), () => Look(a.Id), 8)
        .Called($"{a.By.Label} asks to make {a.Wish.Label}").Id("ask:" + a.Id).With(b => (b.Height, b.Margin, b.Hover) = (50, new(0, 0, 0, 2), Skin.Over));

    private static FrameworkElement Blocked(Who w) => Col(2, Small($"{w.Label} can’t ask you for silicons.").With(t => t.TextAlignment = TextAlignment.Center), Allow(w, Kind.Quiet).Middle()).Pad(9, 8);

    public static Press Allow(Who w, Kind kind) => Btn("Allow again", kind).Does(async () => { await Asks.Allow(w); Say.Line($"{w.Label} can ask you for silicons again."); });

    // ---------- the answers ----------

    private static Creating? _maker;
    private static ISheet? _asking;
    private static Approval? _asked;
    private static Hub? _makes;
    // One for each account that is in use: what it makes, it makes as that one.
    private static Creating Maker()
    {
        if (_maker is not null && _makes == Here.Hub) return _maker;
        if (_maker is not null) _maker.Changed -= Approve;
        (_maker, _makes, _asked, _asking) = (new Creating(Here.Hub), Here.Hub, null, null);
        _maker.Changed += Approve;
        return _maker;
    }

    // Silicon Accounts may want the carbon's approval, once, before a silicon is made.
    private static void Approve()
    {
        var (m, a) = (_maker!, _maker!.Asks);
        if (a is null) { _asked = null; _asking?.Close(); _asking = null; return; }
        if (a == _asked && _asking is not null) return;
        _asked = a;
        _asking?.Close();
        _asking = Here.Shell.Sheet("Let Beetle make silicons", CreatePage.Approving(m, a), 440, () => { if (_asked == a && m.Asks == a) { _asked = null; _asking = null; m.CloseApproval(); } });
    }

    /// <summary>Yes. <paramref name="leave"/> closes what it was said on.</summary>
    public static async Task Create(SiliconAsk a, Action? leave = null)
    {
        try { await Asks.Create(a, Maker()); }
        catch (ApiError e) when (e.Code == "changed")
        {
            // The silicon changed it after they saw it: nothing is made, and they see it as it is now.
            Say.Line(e.Saying);
            _ = Asks.Load();
            leave?.Invoke();
            Look(a.Id);
            return;
        }
        leave?.Invoke();
        Asks.Await(a, Place);
        Say.Line($"Making {a.Wish.Label}. Its chat opens when it is ready.");
    }

    /// <summary>The form people make silicons with, filled in with it.</summary>
    public static async Task Change(SiliconAsk a, SiliconAskWhole? whole = null) { if (await Asks.Change(a, whole)) Here.Shell.Go("new"); }

    /// <summary>No, with a reason if they like, and a way not to be asked by it again.</summary>
    public static void Decline(SiliconAsk a, Action? leave = null)
    {
        ISheet s = null!;
        var never = false;
        var why = new Box { Hint = "I have one for that already.", AcceptsReturn = true, TextWrapping = TextWrapping.Wrap, MinHeight = 76, MaxLength = 500, VerticalContentAlignment = VerticalAlignment.Top }.Id("decline-why");
        s = Here.Shell.Sheet($"Decline {a.Wish.Label}?", Col(16, Col(5, Small($"Tell {a.By.Label} why, if you like"), why),
            Row(12, Col(1, Text($"Don’t let {a.By.Label} ask again", 14.5), Small("Everything it asked you for is declined, and it can’t ask for more silicons.")).Grow(), Toggle(false, on => never = on, $"Don’t let {a.By.Label} ask again").Id("decline-never")),
            Row(8, Btn("Cancel", Kind.Second, null, () => s.Close()), Btn("Decline", Kind.Primary).Does(async () => { await Asks.Decline(a, why.Text, never); s.Close(); leave?.Invoke(); }).Id("decline-yes")).Right()), 440);
    }

    // ---------- everything it would be ----------

    public static void Look(string id)
    {
        ISheet s = null!;
        s = Here.Shell.SheetFrom("New silicon", async () =>
        {
            var w = await Asks.Whole(id);
            var a = w.Ask;
            if (a.ForMe) { s.Name(a.Title); return All(w, () => s.Close()); }
            // It was answered meanwhile: there is nothing left to answer.
            s.Close();
            if (a.Handle is not { } h) Say.Line(a.Mine && !a.MayAnswer ? a.MineWords : $"{a.Title}. {a.Says}"); else if (a.State == "made") Here.Shell.OpenChat("s:" + h); else Here.Shell.Go("new/" + h);
            return Col(0);
        }, 560);
    }

    private static FrameworkElement All(SiliconAskWhole w, Action leave)
    {
        var a = w.Ask;
        var parts = Col(20,
            Row(12, new Avatar(a.By, 44), Col(2, Text(a.WhyWords(Here.Repo.Me?.Org?.Name)), Id_(a.By)).Grow()),
            Round(Row(14, new Avatar(a.Wish, 76), Col(2, Heading(a.Wish.Label), Id_(a.Wish), a.About.IsBlank() ? null : Text(a.About, 15, Skin.Second)).Grow().At(v: VerticalAlignment.Center)), null, 14, new(14), Skin.Line));
        foreach (var p in w.Parts)
            parts.Children.Add(Col(6, [Title(p.Title), p.Note.IsBlank() ? null : Small(p.Note), .. p.Items.Select(i => (UIElement)(i.Text.Length == 0 ? Col(1, Text(i.Title), i.Note.IsBlank() ? null : Small(i.Note)) : Told(i, p.Id == "instructions")))]));
        if (!w.Note.IsBlank()) parts.Children.Add(Round(Small(w.Note, Skin.Second), Skin.Muted, 14, new(12)));
        Press no = Btn("Decline", Kind.Quiet, null, () => Decline(a, leave)).Id("ask-decline"), first = Btn("Change first", Kind.Second).Does(async () => { leave(); await Change(a, w); }).Id("ask-change"), yes = Yes("Create").Does(() => Create(a, leave)).Id("ask-create");
        var all = Scroll(parts);
        all.MaxHeight = Math.Max(220, Here.Shell.ActualHeight - 210);
        return Col(14, all, Row(8, no, new Border().Grow(), first, yes));
    }

    private static TextBlock Id_(Who w) => new() { Text = w.Id, FontFamily = Skin.Mono, FontSize = 13, Foreground = Skin.Soft, TextTrimming = TextTrimming.CharacterEllipsis };

    /// <summary>A text it would be given, as it is.</summary>
    private static FrameworkElement Told(SiliconAskWhole.Item i, bool open)
    {
        var box = new Border();
        var caret = Icon("caret-down", 13, Skin.Soft);
        void Set()
        {
            caret.Text = Skin.Glyph(open ? "caret-up" : "caret-down");
            box.Child = !open ? null : new Border { BorderBrush = Skin.Line, BorderThickness = new(0, 1, 0, 0), Child = Scroll(new Selectable { Text = i.Text, FontFamily = Skin.Mono, FontSize = 13, Foreground = Skin.Ink, TextWrapping = TextWrapping.Wrap, Margin = new(14) }).With(s => s.MaxHeight = 320) };
        }
        Set();
        return Round(Col(0, Tap(Row(10, Col(1, Text(i.Title, 14.5, null, FontWeights.Medium), i.Note.IsBlank() ? null : Small(i.Note)).Grow(), caret).Pad(14, 10), () => { open = !open; Set(); }, 13).Called(i.Title), box), Skin.White, 14, null, Skin.Line);
    }
}

/// <summary>At the top of the chat with a silicon that asked for one: what it wants, the answer, and what came of it.</summary>
public sealed class AskedCards : Border
{
    private readonly Core.Chat _chat;
    private readonly Core.SiliconAsks _asks = Here.Hub.Asks;
    private string _is = "";
    private bool _slim;

    public AskedCards(Core.Chat chat)
    {
        _chat = chat;
        Loaded += (_, _) => { Off(); _asks.Changed += Draw; chat.Changed += Heard; Draw(); };
        Unloaded += (_, _) => Off();
        SizeChanged += (_, _) => { if (_slim != ActualWidth < 660) { _slim = !_slim; Draw(); } };
    }

    private void Off() { _asks.Changed -= Draw; _chat.Changed -= Heard; }
    private void Heard(Part p) { if (p.HasFlag(Part.Header)) Draw(); }

    private void Draw()
    {
        var all = _chat.Silicon ? _asks.In(_chat.Who.Id) : [];
        var now = $"{_slim}|{string.Join('|', all)}";
        if (now == _is) return;
        _is = now;
        Child = all.Count == 0 ? null : Col(0, [.. all.Select(a => (UIElement)new Border { Background = Skin.Canvas, BorderBrush = Skin.Line, BorderThickness = new(0, 0, 0, 1), Padding = new(16, 9, 11, 9), Child = One(a) }.Called(a.Title).Id("asked:" + a.Id))]);
    }

    private FrameworkElement One(SiliconAsk a)
    {
        var words = Row(12, new Avatar(a.Who, 38), Col(1, Text(a.Title, 14.5, null, FontWeights.Medium), a.Says.IsBlank() ? null : Small(a.Says)).Grow().At(v: VerticalAlignment.Center));
        if (a.Waits)
        {
            var buttons = Row(8, Btn("See all", Kind.Quiet, null, () => Asked.Look(a.Id)), Btn("Decline", Kind.Second, null, () => Asked.Decline(a)), Btn("Change first", Kind.Second).Does(() => Asked.Change(a)), Asked.Yes("Create").Does(() => Asked.Create(a)).Id("asked-create"));
            return _slim ? Col(9, words, buttons.Right()) : Row(12, words.Grow(), buttons);
        }
        var open = a.Handle is { } h ? Btn("Open", a.State == "made" ? Kind.Primary : Kind.Second, null, () => { if (a.State == "made") Here.Shell.OpenChat("s:" + h); else Here.Shell.Go("new/" + h); }) : null;
        return Row(8, words.Grow(), a.Making ? new Dots() : open ?? (a.Blocked ? Asked.Allow(a.By, Kind.Second) : null), a.State == "making" ? null : IconBtn("x", "Close", () => Here.Do(() => Here.Hub.Asks.Close(a)), 30, Skin.Second));
    }
}
