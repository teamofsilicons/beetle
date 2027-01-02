namespace Beetle.App.Views;

/// <summary>The Home: the AI accounts silicons think with, and what is left on each.</summary>
public sealed class HomePage : Page_
{
    private readonly HomeModel _m = new(Here.Hub);

    public HomePage(string? inside = null) : base("Home")
    {
        _routing = inside == "models";
        Head.Children.Add(IconBtn("arrow-clockwise", "Look again", () => _ = _m.Load(true)));
        While(() => _m.Changed += Draw, () => _m.Changed -= Draw);
        Talk.Media.Every(TimeSpan.FromMinutes(1), this, () => _ = _m.Load());
        Draw();
        _ = _m.Load();
    }

    private void Draw()
    {
        var c = Col(0);
        if (_m.Problem is { } bad) c.Children.Add(Note(bad, true));
        if (_m.View is not { } v) { Body.Child = _m.Problem is null ? new Dots { HorizontalAlignment = HorizontalAlignment.Center, Margin = new(0, 60, 0, 0) } : c; return; }
        var have = v.Providers.Where(p => p.Accounts.Count > 0).ToList();
        // An organization's is shared by all of its silicons, and who may look at it may not always change it.
        if (Here.Repo.Me?.Org is { } org)
        {
            c.Children.Add(Small(OrgWords.OneHome(org.Name)).Pad(4, 4, 4, 6).Id("one-home"));
            if (!v.Configure) c.Children.Add(Small(have.Count == 0 ? "No model account yet. Ask an owner or admin to connect one." : "You can look at it. Owners and admins change it, and who they let.").Pad(4, 0, 4, 6).Id("home-looks"));
        }
        else if (have.Count == 0) c.Children.Add(Text("Connect an AI account you already pay for. Your silicons think with it.", 15, Skin.Second).Pad(0, 0, 0, 14));
        foreach (var p in have)
        {
            c.Children.Add(Row(8, Mark(p.Id, 20), Text(p.Name, 15, null, FontWeights.SemiBold)).Pad(4, 14, 0, 8));
            c.Children.Add(Card([.. p.Accounts.Select(a => (UIElement)Account(p, a))]));
        }
        if (v.Configure) c.Children.Add(Section(have.Count == 0 ? "Connect one" : "Add an account"));
        if (v.Configure) c.Children.Add(Card([.. v.Providers.Where(p => p.Plugin is not null || p.Ready).Select(p => (UIElement)ListRow(p.Name, p.About.OrNull() ?? p.Message, null, Mark(p.Id, 24), null, () => ConnectSheet.Open(p, null, () => _ = _m.Load(true))))]));
        c.Children.Add(More("Advanced: which model does what", Routing, _routing, on => _routing = on));
        Body.Child = c;
    }

    /// <summary>The organization whose Home it is, or null for their own.</summary>
    internal static string? Whose => Here.Repo.Space.IsOrg ? Here.Repo.Space.Name : null;
    private bool _routing;
    private string? _kind;
    private bool May => _m.View?.Configure != false;

    /// <summary>A provider's logo on a quiet tile.</summary>
    public static FrameworkElement Mark(string id, double size) => Round(Logos.Of(id, size * 0.75).Middle(), Skin.Muted, size * 0.28).Wide(size + 6).Tall(size + 6);

    private FrameworkElement Account(Provider p, HomeAccount a)
    {
        Press more = null!;
        more = IconBtn("dots-three", "More", () => Menu(
            Item("Rename", "pencil-simple", () => Here.Do(async () => { if (await Here.Shell.AskFor("Rename this account", "Name", a.Name, "Save") is { } n) await _m.Rename(a, n); })),
            Item("Check that it works", "pulse", () => Here.Do(async () => { Say.Line($"Asking {a.Name}…"); var (_, words) = await _m.Try(a); Say.Line(words); })),
            Item("Sign in again", "arrow-clockwise", () => ConnectSheet.Open(p, a.Id, () => _ = _m.Load(true))), new Separator(),
            Item("Remove", "trash", () => Here.Do(async () => { if (await Here.Shell.Confirm(SureWords.RemoveAccount(a.Name, _m.View?.Providers.Sum(x => x.Accounts.Count) == 1, Whose))) await _m.Remove(a); }), true)).Open(more), 32, Skin.Second);
        var body = Col(9, Row(8, Col(1, Text(a.Name, 15, null, FontWeights.Medium), a.Plan is { } plan ? Small(plan) : null).Grow(), a.Connected ? null : Badge("Signed out", Skin.Bad, Skin.BadSoft), May ? more : null));
        if (!a.Connected && !May) return body.Pad(14, 11, 10, 14);
        if (!a.Connected) body.Children.Add(Btn("Sign in again", Kind.Primary, null, () => ConnectSheet.Open(p, a.Id, () => _ = _m.Load(true))).Left());
        else if (a.Problem is { } bad) body.Children.Add(Small(bad, Skin.Warn));
        foreach (var m in a.Meters)
        {
            var left = m.LeftPercent;
            var ink = left switch { null => Skin.Faint, < 10 => Skin.Bad, < 25 => Skin.B(0xE09A1A), _ => Skin.Good };
            body.Children.Add(Col(4, Row(8, Small(m.Label ?? "Limit", Skin.Second).Grow(), Small(string.Join(" · ", new[] { left is { } l ? $"{l}% left" : null, m.ResetAt is { } r ? $"resets in {When.Until(r)}" : null }.OfType<string>()))), left is { } x ? new Meter_(x / 100.0, ink) : null));
        }
        return body.Pad(14, 11, 10, 14);
    }

    // ---------- which model does what ----------

    private FrameworkElement Routing()
    {
        var box = new Border { Child = new Dots { Margin = new(14) } };
        async void Read() { await _m.LoadRouting(); Show(); }
        void Reset(string to) => Here.Do(async () => { if (await ResetSheet(to)) { await _m.LoadRouting(); Show(); } });
        void Show()
        {
            if (_m.Routing.IsNull) { box.Child = Small("Your Home can’t say now.").Pad(8); return; }
            var names = _m.Routing["models"].Items.ToDictionary(x => x.S("address"), x => $"{x.Said("label") ?? x.S("name")} · {x.Said("account_label") ?? x.Said("accountLabel") ?? x.Said("name") ?? x.S("provider")}");
            string NameOf(string address) => names.GetValueOrDefault(address) ?? Family(address);
            var c = Col(0, Row(8, Small("For each kind of work, the models your Home tries, in this order. Your silicons follow with their next message.").Grow(), May ? Btn("Reset", Kind.Quiet, "arrow-counter-clockwise", () => Reset("defaults")).Id("routing-reset") : null).Pad(4, 0, 0, 10));
            if (_m.Routing["newer"].IsObject && May) c.Children.Add(Round(Row(10, Text("There are newer lists than yours.", 14).Grow(), Btn("Look at them", Kind.Accent, null, () => Reset("latest"))), Skin.AccentSoft, 13, new(13, 8, 8, 8)).Pad(0, 0, 0, 10));
            c.Children.Add(Card([.. _m.Routing["categories"].Items.Select(cat =>
            {
                var id = cat.S("id");
                var list = cat.Strings("models");
                var head = ListRow(cat.Said("label") ?? id, list.Count == 0 ? "Picked by your Home" : NameOf(list[0]) + (list.Count > 1 ? $", then {list.Count - 1} more" : ""), null, null, Icon(_kind == id ? "caret-down" : "caret-right", 13, Skin.Faint), () => { _kind = _kind == id ? null : id; Show(); }).Id("kind:" + id);
                if (_kind != id) return head;
                async void Save(List<string> next) { try { await _m.SaveRouting(cat, next); } catch (ApiError e) { Say.Line(e.Saying); } await _m.LoadRouting(); Show(); }
                var rows = list.Select((m, i) => (UIElement)Row(4, Small($"{i + 1}").Wide(18), Text(NameOf(m), 14).Grow(),
                    i > 0 && May ? IconBtn("arrow-up", "Earlier", () => { var n = list.ToList(); (n[i - 1], n[i]) = (n[i], n[i - 1]); Save(n); }, 28, Skin.Second) : null,
                    May ? IconBtn("x", "Take out", () => Save([.. list.Where((_, x) => x != i)]), 28, Skin.Second) : null));
                Press add = null!;
                add = Btn("Add a model", Kind.Second, "plus", () => Menu([.. names.Where(n => !list.Contains(n.Key)).Select(n => (object)Item(n.Value, null, () => Save([.. list, n.Key])))]).Open(add));
                return Col(0, head, Col(4, [.. rows, !May ? null : Row(8, add, cat.B("custom") ? Btn("Let the Home pick", Kind.Quiet, null, () => Here.Do(async () => { await _m.ResetRouting(cat); await _m.LoadRouting(); Show(); })) : null).Pad(0, 6, 0, 0)]).Pad(16, 2, 12, 14));
            })]));
            box.Child = c;
        }
        // Drawn again with the page, which is every minute: what is known stays where it is meanwhile.
        if (!_m.Routing.IsNull) Show();
        Read();
        return box;
    }

    /// <summary>"claude/opus/latest" is a family's newest, on whichever account has it: "Claude Opus".</summary>
    private static string Family(string address) => address.Split('/') is [{ Length: > 0 } p, { Length: > 0 } m, ..] ? $"{(p == "gpt" ? "GPT" : char.ToUpperInvariant(p[0]) + p[1..])} {char.ToUpperInvariant(m[0])}{m[1..]}" : address;

    /// <summary>What each list would become, before any of it is done. True when something was changed.</summary>
    private async Task<bool> ResetSheet(string to)
    {
        J seen;
        try { seen = await _m.PreviewReset(to); } catch (ApiError e) { Say.Line(e.Saying); return false; }
        var changes = seen["changes"].Items;
        if (changes.Count == 0) { Say.Line(to == "latest" ? "You have the newest lists." : "Your lists are the usual ones."); return false; }
        var names = _m.Routing["models"].Items.ToDictionary(x => x.S("address"), x => x.Said("label") ?? x.S("name"));
        string One(string address) => names.GetValueOrDefault(address) ?? Family(address);
        string List(J x) => x.Strings("models") is { Count: > 0 } all ? string.Join(", ", all.Select(One)) : "Picked by your Home";
        var picked = changes.Select(x => x.S("id")).ToHashSet();
        var done = new TaskCompletionSource<bool>();
        ISheet sheet = null!;
        var go = Btn(to == "latest" ? "Switch to these" : "Reset these", Kind.Primary);
        go.Does(async () =>
        {
            try { await _m.Reset(seen, picked); done.TrySetResult(true); sheet.Close(); Say.Line("Done. Your silicons follow with their next message."); }
            catch (ApiError e) { Say.Line(e.Saying); if (e.Code == "routing_changed") { done.TrySetResult(true); sheet.Close(); } }
        });
        sheet = Here.Shell.Sheet(to == "latest" ? "The newest lists" : "Back to the usual lists", Col(14, Small(to == "latest" ? "Only what is new changes." : "Thinking levels and fast mode go back to the default too."),
            Card([.. changes.Select(x => (UIElement)ListRow((x.Said("label") ?? x.S("id")) + (x.B("yours") ? " · changed by you" : ""), x["now"].ToString() == x["after"].ToString() ? null : List(x["now"]) == List(x["after"]) ? "Same models, default thinking and speed" : $"{List(x["now"])}  →  {List(x["after"])}", null, null,
                Toggle(true, on => { if (on) picked.Add(x.S("id")); else picked.Remove(x.S("id")); go.IsEnabled = picked.Count > 0; }, x.Said("label") ?? x.S("id"))))]),
            Row(8, Btn("Cancel", Kind.Second, null, () => sheet.Close()), go).Right()), 560, () => done.TrySetResult(false));
        return await done.Task;
    }
}

/// <summary>Signing an AI account in, a step at a time, with what will happen on the provider's page said first.</summary>
public static class ConnectSheet
{
    /// <summary>A provider that runs many others' models can be connected in several ways: one of them is chosen first. The ones everyone knows go straight to their own sign-in.</summary>
    public static void Open(Provider p, string? account, Action done, ConnectWay? way = null)
    {
        ISheet s = null!;
        if (way is null && p.Choices is { Count: 1 } one) way = one[0];
        if (way is null && p.Choices is { Count: > 1 } all)
        {
            s = Here.Shell.Sheet($"Connect {p.Name}", Ways(all, w => { s.Close(); Open(p, account, done, w); }), 420);
            return;
        }
        var c = new Connecting(Here.Api, p, account, way);
        var (box, off) = Steps(c, () => { s.Close(); Say.Line(SureWords.Connected(p.Name, HomePage.Whose)); done(); }, () => { s.Close(); Open(p, account, done, way); });
        s = Here.Shell.Sheet($"Connect {p.Name}", box, 460, () => { off(); if (!c.Over) _ = c.Cancel(); });
        _ = c.Start();
    }

    public static FrameworkElement Ways(IReadOnlyList<ConnectWay> all, Action<ConnectWay> picked) => Col(12, Text("What do you want to use it with?", 14.5, Skin.Second),
        Card([.. all.Select(w => (UIElement)ListRow(w.Words, null, w.Method switch { "api_key" => "key", "local" => "desktop", _ => "user-circle" }, click: () => picked(w)).Id($"way:{w.Slot}:{w.Method}"))]));

    /// <summary>The steps themselves, drawn anew as they go on, and what stops that.</summary>
    public static (FrameworkElement Box, Action Off) Steps(Connecting c, Action done, Action again)
    {
        var p = c.Provider;
        var box = new Border { Child = new Dots { HorizontalAlignment = HorizontalAlignment.Center, Height = 80 } };
        string? drawn = null;
        FrameworkElement Step(int n, string title, params UIElement?[] more) => Row(12, Round(Text($"{n}", 13, Skin.Second, FontWeights.SemiBold).Middle(), Skin.Muted, 8).Wide(26).Tall(26).Top(), Col(7, [Text(title, 15, null, FontWeights.Medium), .. more]).Grow());
        var wait = Row(8, new Dots(), Small("Waiting for you there…"));
        void Draw()
        {
            if (c.Connected is not null) { done(); return; }
            if (c.Problem is { } bad) { drawn = null; box.Child = Col(14, Text(bad, 14.5, Skin.Bad), Btn("Try again", Kind.Primary, null, again).Left()); return; }
            if (c.Step is not { } st) return;
            ((TextBlock)wait.Children[1]).Text = c.Interrupted ? "Connection interrupted. Trying again…" : "Waiting for you there…";
            if (c.Note is { } note) Say.Line(note);
            // A browser that comes back by itself leaves nothing to copy, until it turns out it has to be pasted after all.
            var back = c.Listening || c.Working && st.Kind == "oauth" && drawn == st.Id + "back";
            if (back) ((TextBlock)wait.Children[1]).Text = c.Working ? "Finishing…" : "Waiting for you to sign in…";
            var now = st.Id + (back ? "back" : st.Kind);
            if (drawn == now) return;
            drawn = now;
            var safe = Small(SureWords.BeforeSignIn(p.Name, HomePage.Whose));
            var go = Btn($"Open {p.Name}", Kind.Primary, "arrow-square-out", () => Web.Open(st.Url)).Left().Id("connect-open");
            switch (st.Kind)
            {
                case "device_code":
                    box.Child = Col(18, safe, Step(1, "Copy this code", Row(8, new Selectable { Text = st.UserCode, FontFamily = Skin.Mono, FontSize = 22, Foreground = Skin.Ink }, Btn("Copy", Kind.Second, "copy", () => { if (Pasteboard.Put(st.UserCode)) Say.Line("Copied."); }))), Step(2, "Open the page and enter it", go), Step(3, "Come back here", wait));
                    break;
                case "oauth" when back:
                    box.Child = Col(18, safe, Step(1, "Open the page and sign in", go), Step(2, "Come back here", wait, Btn("Paste the address instead", Kind.Quiet, null, c.Paste).Left()));
                    break;
                case "oauth":
                {
                    var code = new Box { Hint = st.CodeOnly ? "Paste the code" : "Paste the address or code", Text = c.Landed ?? "" };
                    var send = Btn("Connect", Kind.Primary).Does(() => code.Text.IsBlank() ? Task.CompletedTask : c.Submit(code.Text));
                    code.Done(_ => send.RaiseEvent(new RoutedEventArgs(System.Windows.Controls.Primitives.ButtonBase.ClickEvent)));
                    box.Child = Col(18, safe, Step(1, "Open the page and sign in", go), st.CodeOnly ? Step(2, "Copy the code it shows", Small("All of it.")) : Step(2, "Copy the address you land on", Small("The page won’t load. That’s expected. Copy the whole address from the address bar, or the code if it shows one.")),
                        Step(3, "Paste it here", Row(8, code.Grow(), send)));
                    break;
                }
                case "form" when st.Fields.Count > 0:
                {
                    var get = new Dictionary<string, Func<string>>();
                    var rows = new List<UIElement?>();
                    foreach (var f in st.Fields)
                    {
                        FrameworkElement field;
                        var label = c.LabelOf(f);
                        if (f.Secret) { var pw = new PasswordBox(); get[f.Name] = () => pw.Password; field = pw.Called(label); }
                        else { var b = new Box { Hint = f.Placeholder }; get[f.Name] = () => b.Text; field = b.Called(label); }
                        rows.Add(Col(5, Small(label), field.Id("field:" + f.Name)));
                    }
                    rows.Add(Small(SureWords.WithKey(p.Name, HomePage.Whose)));
                    rows.Add(Btn("Connect", Kind.Primary).Does(async () =>
                    {
                        if (st.Fields.Any(f => f.Required && get[f.Name]().IsBlank())) { Say.Line("Fill the field in first."); return; }
                        await c.Submit(get.ToDictionary(g => g.Key, g => g.Value()));
                    }).Left());
                    box.Child = Col(14, [.. rows]);
                    break;
                }
                default: box.Child = Text($"{p.Name} asks for something this app doesn’t know ({st.Title.OrNull() ?? st.Kind}).", 14.5, Skin.Second); break;
            }
        }
        c.Changed += Draw;
        return (box, () => c.Changed -= Draw);
    }
}
